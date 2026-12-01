import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerServiceBookingRoutes } from '../src/service-booking-routes.js';
import {
  localDateTimeToUtc,
  slotClaimStarts,
  utcToLocalDateTime,
} from '../src/booking-time.js';

function routeCaller(pool) {
  const handlers = new Map();
  const router = {};
  for (const method of ['get', 'post', 'patch', 'delete']) {
    router[method] = (path, ...callbacks) => handlers.set(`${method.toUpperCase()} ${path}`, callbacks);
  }
  registerServiceBookingRoutes(router, { pool, authenticate: (req, res, next) => next() });
  return async (method, path, req = {}) => {
    const callbacks = handlers.get(`${method.toUpperCase()} ${path}`);
    assert.ok(callbacks, `Expected route ${method.toUpperCase()} ${path}`);
    const response = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    const request = {
      params: {},
      query: {},
      body: {},
      get(name) {
        return this.headers?.[name.toLowerCase()] || '';
      },
      ...req,
    };
    let index = 0;
    const next = async (error) => {
      if (error) throw error;
      index += 1;
      if (index < callbacks.length) await callbacks[index](request, response, next);
    };
    await callbacks[0](request, response, next);
    return response;
  };
}

function assertTiDbLockingReadOrder(sql) {
  const normalized = sql.replace(/\s+/g, ' ').trim();
  if (normalized.includes('FOR UPDATE')) {
    assert.match(normalized, /LIMIT 1 FOR UPDATE$/);
  }
}

function createBookingPool({
  status = 'published',
  blocked = false,
  deliveryMethod = 'online',
  coverage = [],
} = {}) {
  const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const dateParts = date.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2])).getUTCDay();
  const service = {
    id: 'service-1',
    provider_user_id: 'provider-1',
    provider_role: 'professional',
    title: 'Consultation',
    status,
    duration_value: 60,
    duration_unit: 'minutes',
    booking_lead_time_hours: 0,
    delivery_method: deliveryMethod,
    customer_requirements: null,
    booking_constraints: JSON.stringify({
      bookingEnabled: true,
      timeZone: 'UTC',
      bufferMinutes: 15,
      bookingWindowDays: 30,
    }),
    cancellation_policy: null,
    packages: '[]',
    addons: '[]',
    pricing_type: 'fixed',
    price_amount: '100.00',
    price_currency: 'INR',
    listing_status: 'published',
    is_public: 1,
    visibility: 'public',
    moderation_status: 'approved',
  };
  const bookings = new Map();
  const claims = new Map();

  function queryResult(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    assertTiDbLockingReadOrder(normalized);
    if (normalized.startsWith('INSERT INTO notifications')) return [{ affectedRows: 1 }];
    if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
    if (normalized.startsWith('SELECT role FROM user_roles')) return [[{ role: 'customer' }]];
    if (normalized.startsWith('SELECT s.id, s.provider_user_id')) return [[{ ...service, id: params[0] }]];
    if (normalized.startsWith('SELECT city FROM service_locations')) return [coverage];
    if (normalized.startsWith('SELECT is_blocked FROM service_availability_exceptions')) {
      return [blocked ? [{ is_blocked: 1 }] : []];
    }
    if (normalized.startsWith('SELECT start_time, end_time FROM service_availability')) {
      return [[{ start_time: '09:00:00', end_time: '17:00:00' }]];
    }
    if (normalized.startsWith('SELECT slot_start_utc, booking_id FROM service_booking_slot_claims')) {
      const [providerId, from, to] = params;
      return [[...claims.entries()]
        .filter(([key, bookingId]) => key.startsWith(`${providerId}|`) &&
          key.slice(providerId.length + 1) >= from &&
          key.slice(providerId.length + 1) < to)
        .map(([key, bookingId]) => ({
          slot_start_utc: key.slice(providerId.length + 1),
          booking_id: bookingId,
        }))];
    }
    if (normalized.startsWith('SELECT id, request_hash FROM service_bookings')) {
      const found = [...bookings.values()].find((booking) =>
        booking.customer_user_id === params[0] && booking.idempotency_key === params[1]
      );
      return [found ? [{ id: found.id, request_hash: found.request_hash }] : []];
    }
    if (normalized.startsWith('SELECT b.*, s.title AS service_title')) {
      const found = bookings.get(params[0]);
      return [found ? [{ ...found, service_title: service.title }] : []];
    }
    throw new Error(`Unexpected Phase 15 SQL: ${normalized}`);
  }

  const pool = {
    date,
    dayOfWeek,
    bookings,
    claims,
    service,
    async query(sql, params = []) {
      return queryResult(sql, params);
    },
    async getConnection() {
      let stagedBooking = null;
      const stagedClaims = [];
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          assertTiDbLockingReadOrder(normalized);
          if (normalized.startsWith('INSERT INTO service_bookings')) {
            stagedBooking = {
              id: params[0],
              service_id: params[1],
              customer_user_id: params[2],
              provider_user_id: params[3],
              provider_role: params[4],
              idempotency_key: params[5],
              request_hash: params[6],
              starts_at: params[7],
              ends_at: params[8],
              busy_until: params[9],
              time_zone: params[10],
              delivery_method: params[11],
              service_location: params[12],
              customer_name: params[13],
              customer_phone: params[14],
              customer_notes: params[15],
              selected_options: params[16],
              price_amount: params[17],
              price_currency: params[18],
              status: 'pending_confirmation',
              requested_starts_at: null,
            };
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO service_booking_slot_claims')) {
            const key = `${params[0]}|${params[1]}`;
            if (claims.has(key)) {
              const error = new Error('Duplicate slot claim.');
              error.code = 'ER_DUP_ENTRY';
              throw error;
            }
            claims.set(key, params[2]);
            stagedClaims.push(key);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO service_booking_status_history') ||
              normalized.startsWith('INSERT INTO service_booking_events')) {
            return [{ affectedRows: 1 }];
          }
          return queryResult(normalized, params);
        },
        async beginTransaction() {},
        async commit() {
          if (stagedBooking) bookings.set(stagedBooking.id, stagedBooking);
        },
        async rollback() {
          for (const key of stagedClaims) claims.delete(key);
        },
        release() {},
      };
    },
  };
  return pool;
}

function createBookingRequest(pool, {
  key = randomUUID(),
  startsAt,
  customer = 'customer-1',
  serviceId = 'service-1',
  deliveryMethod = 'online',
  serviceLocation = null,
} = {}) {
  return {
    auth: { userId: customer },
    params: { id: serviceId },
    headers: { 'idempotency-key': key },
    body: {
      startsAt,
      deliveryMethod,
      serviceLocation,
      customerName: 'Casey Customer',
      customerPhone: '+1 555 555 1234',
    },
  };
}

function createStatusPool(booking) {
  const history = [];
  const events = [];
  return {
    history,
    events,
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT b.*, s.title AS service_title')) {
        return [[{ ...booking, service_title: 'Consultation' }]];
      }
      throw new Error(`Unexpected Phase 15 status SQL: ${normalized}`);
    },
    async getConnection() {
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          assertTiDbLockingReadOrder(normalized);
          if (normalized.startsWith('SELECT * FROM service_bookings')) return [[booking]];
          if (normalized.startsWith('DELETE FROM service_booking_slot_claims')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('UPDATE service_bookings SET status')) {
            booking.status = params[0];
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO service_booking_status_history')) {
            history.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO service_booking_events')) {
            events.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO notifications')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
          throw new Error(`Unexpected Phase 15 transaction SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
}

test('Phase 15 timezone conversion preserves provider wall time and rejects DST gaps/ambiguity', () => {
  const india = localDateTimeToUtc('2026-01-15', '09:00', 'Asia/Kolkata');
  assert.equal(india.toISOString(), '2026-01-15T03:30:00.000Z');
  assert.deepEqual(utcToLocalDateTime(india, 'Asia/Kolkata'), {
    date: '2026-01-15',
    time: '09:00',
  });
  assert.equal(localDateTimeToUtc('2026-03-08', '02:30', 'America/New_York'), null);
  assert.equal(localDateTimeToUtc('2026-11-01', '01:30', 'America/New_York'), null);
});

test('Phase 15 slot claims use provider-wide fixed UTC intervals including buffer time', () => {
  const startsAt = new Date('2026-01-15T09:05:00.000Z');
  const busyUntil = new Date('2026-01-15T10:20:00.000Z');
  assert.deepEqual(
    slotClaimStarts(startsAt, busyUntil).map((dateValue) => dateValue.toISOString()),
    [
      '2026-01-15T09:00:00.000Z',
      '2026-01-15T09:15:00.000Z',
      '2026-01-15T09:30:00.000Z',
      '2026-01-15T09:45:00.000Z',
      '2026-01-15T10:00:00.000Z',
      '2026-01-15T10:15:00.000Z',
    ]
  );
});

test('Phase 15 availability observes working hours, blocked dates, and timezone output', async () => {
  const pool = createBookingPool();
  const call = routeCaller(pool);
  const response = await call('GET', '/marketplace/services/:id/availability', {
    params: { id: 'service-1' },
    query: { date: pool.date },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.timeZone, 'UTC');
  assert.ok(response.body.slots.length > 0);
  assert.ok(response.body.slots.every((slot) => slot.price.totalAmount === 100));

  const blockedPool = createBookingPool({ blocked: true });
  const blocked = await routeCaller(blockedPool)('GET', '/marketplace/services/:id/availability', {
    params: { id: 'service-1' },
    query: { date: blockedPool.date },
  });
  assert.equal(blocked.statusCode, 200);
  assert.deepEqual(blocked.body.slots, []);
});

test('Phase 15 provider-wide slot claims reject concurrent bookings across services', async () => {
  const pool = createBookingPool();
  const call = routeCaller(pool);
  const startsAt = localDateTimeToUtc(pool.date, '12:00', 'UTC').toISOString();
  const first = createBookingRequest(pool, { startsAt, serviceId: 'service-1' });
  const second = createBookingRequest(pool, { startsAt, serviceId: 'service-2' });
  const responses = await Promise.all([
    call('POST', '/marketplace/services/:id/bookings', first),
    call('POST', '/marketplace/services/:id/bookings', second),
  ]);

  assert.deepEqual(responses.map((response) => response.statusCode).sort(), [201, 409]);
  assert.equal(pool.bookings.size, 1);
  assert.ok(pool.claims.size > 0);
});

test('Phase 15 service-area matching does not accept a city as an address substring', async () => {
  const pool = createBookingPool({
    deliveryMethod: 'customer_location',
    coverage: [{ city: 'New York' }],
  });
  const call = routeCaller(pool);
  const startsAt = localDateTimeToUtc(pool.date, '12:00', 'UTC').toISOString();
  const response = await call('POST', '/marketplace/services/:id/bookings', createBookingRequest(pool, {
    startsAt,
    deliveryMethod: 'customer_location',
    serviceLocation: '123 Main Street, Newark',
  }));

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.code, 'outside_service_area');
  assert.equal(pool.bookings.size, 0);

  const allowed = await call('POST', '/marketplace/services/:id/bookings', createBookingRequest(pool, {
    startsAt: localDateTimeToUtc(pool.date, '13:00', 'UTC').toISOString(),
    deliveryMethod: 'customer_location',
    serviceLocation: '123 Main Street, New York, NY',
  }));
  assert.equal(allowed.statusCode, 201);
  assert.equal(allowed.body.booking.serviceLocation, '123 Main Street, New York, NY');
});

test('Phase 15 rechecks service publication after slot selection and supports idempotent retries', async () => {
  const pool = createBookingPool();
  const call = routeCaller(pool);
  const startsAt = localDateTimeToUtc(pool.date, '13:00', 'UTC').toISOString();
  const request = createBookingRequest(pool, { startsAt });

  const created = await call('POST', '/marketplace/services/:id/bookings', request);
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.booking.status, 'pending_confirmation');
  assert.equal(Object.hasOwn(created.body.booking, 'customerUserId'), false);
  assert.equal(Object.hasOwn(created.body.booking, 'providerUserId'), false);

  const retry = await call('POST', '/marketplace/services/:id/bookings', request);
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body.idempotentReplay, true);
  assert.equal(pool.bookings.size, 1);

  pool.service.status = 'paused';
  const paused = await call('POST', '/marketplace/services/:id/bookings', createBookingRequest(pool, {
    startsAt: localDateTimeToUtc(pool.date, '14:00', 'UTC').toISOString(),
  }));
  assert.equal(paused.statusCode, 409);
  assert.equal(paused.body.code, 'service_unavailable');
});

test('Phase 15 cancellation records status history and releases the customer booking claims', async () => {
  const start = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 23).replace('T', ' ');
  const booking = {
    id: 'booking-1',
    service_id: 'service-1',
    customer_user_id: 'customer-1',
    provider_user_id: 'provider-1',
    provider_role: 'professional',
    status: 'confirmed',
    starts_at: start,
    ends_at: start,
    busy_until: start,
    time_zone: 'UTC',
    delivery_method: 'online',
    customer_name: 'Casey Customer',
    customer_phone: '+1 555 555 1234',
    customer_notes: null,
    selected_options: '{}',
    price_amount: '100.00',
    price_currency: 'INR',
    requested_starts_at: null,
  };
  const pool = createStatusPool(booking);
  const response = await routeCaller(pool)('PATCH', '/marketplace/bookings/:id', {
    auth: { userId: 'customer-1' },
    params: { id: 'booking-1' },
    body: { action: 'cancel', reason: 'Plans changed' },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.booking.status, 'cancelled');
  assert.equal(pool.history.length, 1);
  assert.equal(pool.events.length, 1);
  assert.equal(pool.events[0][2], 'booking.cancelled');
});

test('Phase 15 booking mutations hide bookings from unrelated accounts', async () => {
  const booking = {
    id: 'booking-private',
    customer_user_id: 'customer-owner',
    provider_user_id: 'provider-owner',
    provider_role: 'professional',
    status: 'pending_confirmation',
  };
  const pool = {
    async getConnection() {
      return {
        async query(sql) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          assertTiDbLockingReadOrder(normalized);
          assert.match(normalized, /SELECT \* FROM service_bookings/);
          return [[booking]];
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  const response = await routeCaller(pool)('PATCH', '/marketplace/bookings/:id', {
    auth: { userId: 'unrelated-user' },
    params: { id: 'booking-private' },
    body: { action: 'accept' },
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.body.code, 'booking_not_found');
});
