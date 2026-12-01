import { createHash, randomUUID } from 'node:crypto';
import { withTransaction } from './listing-engine.js';
import { enqueueUserNotification } from './communication-service.js';
import {
  isValidBookingDate,
  isValidTimeZone,
  localDateTimeToUtc,
  readUtcDateTime,
  slotClaimStarts,
  utcSqlDateTime,
  utcToLocalDateTime,
} from './booking-time.js';

const PHONE_PATTERN = /^\+?[0-9\s().-]{7,32}$/;

function sendError(res, status, code, message) {
  return res.status(status).json({ code, message });
}

function parseJson(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function parsePositiveInteger(value, fallback, max) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? Math.min(parsed, max)
    : fallback;
}

function parseDateTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

function durationInMinutes(service, packageIndex, addonIndexes) {
  const packages = parseJson(service.packages, []);
  const addons = parseJson(service.addons, []);
  let baseDuration = Number(service.duration_value);
  if (!Number.isFinite(baseDuration) || baseDuration <= 0) return null;
  if (service.duration_unit === 'hours') baseDuration *= 60;
  else if (service.duration_unit === 'days') baseDuration *= 1440;
  else if (service.duration_unit !== 'minutes') return null;

  let selectedPackage = null;
  if (packageIndex !== null && packageIndex !== undefined) {
    if (!Number.isInteger(packageIndex) || packageIndex < 0 || packageIndex >= packages.length) {
      return null;
    }
    selectedPackage = packages[packageIndex];
    if (Number.isFinite(Number(selectedPackage.durationValue)) && Number(selectedPackage.durationValue) > 0) {
      const unit = selectedPackage.durationUnit || service.duration_unit;
      baseDuration = Number(selectedPackage.durationValue) *
        (unit === 'hours' ? 60 : unit === 'days' ? 1440 : unit === 'minutes' ? 1 : NaN);
    }
  }

  let addonsDuration = 0;
  for (const index of addonIndexes) {
    if (!Number.isInteger(index) || index < 0 || index >= addons.length) return null;
    addonsDuration += Number(addons[index].durationMinutes || 0);
  }
  const total = baseDuration + addonsDuration;
  return Number.isFinite(total) && total > 0 && total <= 1440 ? total : null;
}

function priceBreakdown(service, packageIndex, addonIndexes, durationMinutes) {
  const pricingType = service.pricing_type;
  if (!['fixed', 'per_visit', 'hourly'].includes(pricingType)) return null;
  const packages = parseJson(service.packages, []);
  const addons = parseJson(service.addons, []);
  const packageHasPrice = packageIndex !== null &&
    packages[packageIndex]?.price !== null &&
    packages[packageIndex]?.price !== undefined;
  const basePrice = packageHasPrice
    ? Number(packages[packageIndex].price)
    : Number(service.price_amount);
  if (!Number.isFinite(basePrice) || basePrice < 0) return null;
  const baseAmount = pricingType === 'hourly' && !packageHasPrice
    ? Math.round((basePrice * durationMinutes / 60) * 100) / 100
    : basePrice;
  let addonAmount = 0;
  for (const index of addonIndexes) {
    const addonPrice = addons[index]?.price;
    if (addonPrice === null || addonPrice === undefined || !Number.isFinite(Number(addonPrice))) {
      return null;
    }
    addonAmount += Number(addonPrice);
  }
  return {
    baseAmount,
    addonAmount,
    totalAmount: Math.round((baseAmount + addonAmount) * 100) / 100,
    currency: service.price_currency || 'INR',
  };
}

function bookingSettings(service) {
  const constraints = parseJson(service.booking_constraints, {});
  const timeZone = constraints.timeZone;
  const bufferMinutes = Number(constraints.bufferMinutes || 0);
  const bookingWindowDays = Number(constraints.bookingWindowDays || 60);
  return {
    constraints,
    timeZone,
    bufferMinutes,
    bookingWindowDays,
    bookable: constraints.bookingEnabled === true &&
      isValidTimeZone(timeZone) &&
      Number.isInteger(bufferMinutes) && bufferMinutes >= 0 && bufferMinutes <= 240 &&
      Number.isInteger(bookingWindowDays) && bookingWindowDays > 0 && bookingWindowDays <= 365 &&
      durationInMinutes(service, null, []) !== null &&
      priceBreakdown(service, null, [], durationInMinutes(service, null, [])) !== null,
  };
}

function isoDateForUtc(date, timeZone) {
  return utcToLocalDateTime(date, timeZone)?.date || null;
}

function dateOffset(from, to) {
  const fromParts = from.split('-').map(Number);
  const toParts = to.split('-').map(Number);
  return Math.round((
    Date.UTC(toParts[0], toParts[1] - 1, toParts[2]) -
    Date.UTC(fromParts[0], fromParts[1] - 1, fromParts[2])
  ) / 86400000);
}

function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(String(value || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function normalizeLocationPhrase(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(' ') || '';
}

function addressContainsLocationPhrase(address, phrase) {
  const normalizedAddress = normalizeLocationPhrase(address);
  const normalizedPhrase = normalizeLocationPhrase(phrase);
  return Boolean(normalizedPhrase) &&
    ` ${normalizedAddress} `.includes(` ${normalizedPhrase} `);
}

function localTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

async function loadService(connection, serviceId, { lock = false } = {}) {
  const [rows] = await connection.query(
    `SELECT s.id, s.provider_user_id, s.provider_role, s.title, s.status,
            s.duration_value, s.duration_unit, s.booking_lead_time_hours,
            s.delivery_method, s.customer_requirements, s.booking_constraints,
            s.cancellation_policy, s.packages, s.addons,
            p.pricing_type, p.amount AS price_amount, p.currency AS price_currency,
            ml.status AS listing_status, ml.is_public, ml.visibility,
            ml.moderation_status
       FROM services s
       LEFT JOIN service_pricing p ON p.service_id = s.id
       LEFT JOIN marketplace_listings ml ON ml.id = s.id AND ml.listing_type = 'service'
      WHERE s.id = ?
      LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [serviceId]
  );
  return rows[0] || null;
}

function isPublicService(service) {
  return service?.status === 'published' &&
    service.listing_status === 'published' &&
    Boolean(service.is_public) &&
    service.visibility === 'public' &&
    ['not_required', 'approved'].includes(service.moderation_status);
}

async function loadAvailability(connection, service, date, selection = {}, excludeBookingId = null) {
  const settings = bookingSettings(service);
  if (!isPublicService(service) || !settings.bookable) return { error: 'service_not_bookable' };
  if (!isValidBookingDate(date)) return { error: 'invalid_date' };

  const today = isoDateForUtc(new Date(), settings.timeZone);
  const offset = dateOffset(today, date);
  if (offset < 0 || offset > settings.bookingWindowDays) return { error: 'outside_booking_window' };

  const [exceptions] = await connection.query(
    `SELECT is_blocked FROM service_availability_exceptions
      WHERE service_id = ? AND exception_date = ? LIMIT 1`,
    [service.id, date]
  );
  if (exceptions[0]?.is_blocked) {
    return { slots: [], settings, durationMinutes: null, selection: null };
  }

  const dateValues = date.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(dateValues[0], dateValues[1] - 1, dateValues[2])).getUTCDay();
  const [workHours] = await connection.query(
    `SELECT start_time, end_time FROM service_availability
      WHERE service_id = ? AND day_of_week = ? AND is_unavailable = FALSE
      ORDER BY start_time`,
    [service.id, dayOfWeek]
  );
  if (!workHours.length) return { slots: [], settings, durationMinutes: null, selection: null };

  const packageIndex = selection.packageIndex === undefined || selection.packageIndex === null
    ? null
    : Number(selection.packageIndex);
  const addonIndexes = selection.addonIndexes === undefined
    ? []
    : selection.addonIndexes;
  if (!Array.isArray(addonIndexes) || addonIndexes.length > 10) return { error: 'invalid_options' };
  const durationMinutesValue = durationInMinutes(service, packageIndex, addonIndexes);
  if (!durationMinutesValue) return { error: 'invalid_options' };
  const price = priceBreakdown(service, packageIndex, addonIndexes, durationMinutesValue);
  if (!price) return { error: 'invalid_options' };

  const candidates = [];
  for (const window of workHours) {
    const startMinute = timeToMinutes(window.start_time);
    const endMinute = timeToMinutes(window.end_time);
    if (startMinute === null || endMinute === null) continue;
    for (
      let minute = startMinute;
      minute + durationMinutesValue + settings.bufferMinutes <= endMinute;
      minute += 15
    ) {
      const localStart = localDateTimeToUtc(date, localTime(minute), settings.timeZone);
      if (!localStart) continue;
      const endAt = addMinutes(localStart, durationMinutesValue);
      const busyUntil = addMinutes(endAt, settings.bufferMinutes);
      if (localStart.getTime() <= Date.now() + Number(service.booking_lead_time_hours || 0) * 3600000) {
        continue;
      }
      candidates.push({
        startsAt: localStart,
        endsAt: endAt,
        busyUntil,
        price,
      });
    }
  }

  if (!candidates.length) {
    return { slots: [], settings, durationMinutes: durationMinutesValue, selection: { packageIndex, addonIndexes } };
  }

  const claimStarts = candidates.flatMap((candidate) =>
    slotClaimStarts(candidate.startsAt, candidate.busyUntil)
  );
  const firstClaim = new Date(Math.min(...claimStarts.map((value) => value.getTime())));
  const lastClaim = new Date(Math.max(...claimStarts.map((value) => value.getTime())) + 15 * 60 * 1000);
  const [existingClaims] = await connection.query(
    `SELECT slot_start_utc, booking_id FROM service_booking_slot_claims
      WHERE provider_user_id = ? AND slot_start_utc >= ? AND slot_start_utc < ?`,
    [service.provider_user_id, utcSqlDateTime(firstClaim), utcSqlDateTime(lastClaim)]
  );
  const claimed = new Set(existingClaims
    .filter((row) => row.booking_id !== excludeBookingId)
    .map((row) => readUtcDateTime(row.slot_start_utc)?.getTime()));
  const slots = candidates
    .filter((candidate) => slotClaimStarts(candidate.startsAt, candidate.busyUntil)
      .every((claim) => !claimed.has(claim.getTime())))
    .map((candidate) => ({
      startsAt: candidate.startsAt.toISOString(),
      endsAt: candidate.endsAt.toISOString(),
      price: candidate.price,
    }));

  return {
    slots,
    settings,
    durationMinutes: durationMinutesValue,
    selection: { packageIndex, addonIndexes },
  };
}

async function insertSlotClaims(connection, providerId, bookingId, startsAt, busyUntil, { allowOwn = false } = {}) {
  const claims = slotClaimStarts(startsAt, busyUntil);
  if (!claims.length) return;
  let ownClaims = new Set();
  if (allowOwn) {
    const [existing] = await connection.query(
      `SELECT slot_start_utc FROM service_booking_slot_claims
        WHERE provider_user_id = ? AND booking_id = ?`,
      [providerId, bookingId]
    );
    ownClaims = new Set(existing.map((row) =>
      readUtcDateTime(row.slot_start_utc)?.getTime()
    ));
  }
  for (const claim of claims) {
    if (ownClaims.has(claim.getTime())) continue;
    await connection.query(
      `INSERT INTO service_booking_slot_claims (provider_user_id, slot_start_utc, booking_id)
       VALUES (?, ?, ?)`,
      [providerId, utcSqlDateTime(claim), bookingId]
    );
  }
}

async function appendBookingEvent(connection, bookingId, eventType, payload) {
  await connection.query(
    `INSERT INTO service_booking_events (id, booking_id, event_type, payload)
     VALUES (?, ?, ?, ?)`,
    [randomUUID(), bookingId, eventType, JSON.stringify(payload || {})]
  );
}

async function changeBookingStatus(connection, booking, nextStatus, actorId, reason = null) {
  await connection.query(
    `UPDATE service_bookings SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = ?`,
    [nextStatus, booking.id, booking.status]
  );
  const historyId = randomUUID();
  await connection.query(
    `INSERT INTO service_booking_status_history
       (id, booking_id, from_status, to_status, actor_user_id, reason)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [historyId, booking.id, booking.status, nextStatus, actorId, reason]
  );
  const eventType = {
    confirmed: 'booking.accepted',
    rejected: 'booking.rejected',
    reschedule_requested: 'booking.rescheduled',
    reschedule_proposed: 'booking.rescheduled',
    cancelled: 'booking.cancelled',
    completed: 'booking.completed',
  }[nextStatus];
  if (eventType) await appendBookingEvent(connection, booking.id, eventType, { status: nextStatus });
  const recipientId = actorId === booking.customer_user_id
    ? booking.provider_user_id
    : booking.customer_user_id;
  await enqueueUserNotification(connection, {
    userId: recipientId,
    category: 'bookings',
    eventType: eventType || 'booking.status_changed',
    title: 'Booking update',
    body: `Your booking status is now ${nextStatus.replaceAll('_', ' ')}.`,
    targetType: 'booking',
    targetId: booking.id,
    targetUrl: '/service-bookings',
    dedupeKey: `booking-status:${historyId}`,
  });
}

function mapBooking(row) {
  return {
    id: row.id,
    serviceId: row.service_id,
    serviceTitle: row.service_title,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    providerRole: row.provider_role,
    status: row.status,
    startsAt: readUtcDateTime(row.starts_at)?.toISOString() || null,
    endsAt: readUtcDateTime(row.ends_at)?.toISOString() || null,
    timeZone: row.time_zone,
    deliveryMethod: row.delivery_method,
    serviceLocation: row.service_location,
    customerNotes: row.customer_notes,
    selectedOptions: parseJson(row.selected_options, {}),
    priceAmount: row.price_amount === null ? null : Number(row.price_amount),
    priceCurrency: row.price_currency || null,
    requestedStartsAt: readUtcDateTime(row.requested_starts_at)?.toISOString() || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function loadBooking(connection, id, lock = false) {
  const [rows] = await connection.query(
    `SELECT * FROM service_bookings WHERE id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return rows[0] || null;
}

async function requireRequestedSlot(connection, service, startsAt, selection, excludeBookingId = null) {
  const local = utcToLocalDateTime(startsAt, bookingSettings(service).timeZone);
  if (!local) return null;
  const available = await loadAvailability(connection, service, local.date, selection, excludeBookingId);
  if (!available.slots) return null;
  const matching = available.slots.find((slot) => new Date(slot.startsAt).getTime() === startsAt.getTime());
  if (!matching) return null;
  const settings = bookingSettings(service);
  return {
    ...matching,
    busyUntil: addMinutes(new Date(matching.endsAt), settings.bufferMinutes),
    durationMinutes: available.durationMinutes,
  };
}

export function registerServiceBookingRoutes(router, { pool, authenticate }) {
  router.get('/marketplace/services/:id/availability', async (req, res, next) => {
    try {
      const service = await loadService(pool, req.params.id);
      if (!service || !isPublicService(service)) {
        return sendError(res, 404, 'service_not_found', 'Published service was not found.');
      }
      const date = typeof req.query.date === 'string' ? req.query.date : '';
      const result = await loadAvailability(pool, service, date, {
        packageIndex: req.query.packageIndex === undefined ? null : Number(req.query.packageIndex),
        addonIndexes: typeof req.query.addonIndexes === 'string' && req.query.addonIndexes
          ? req.query.addonIndexes.split(',').map(Number)
          : [],
      });
      if (result.error === 'invalid_date') {
        return sendError(res, 400, 'invalid_date', 'Choose a valid date in YYYY-MM-DD format.');
      }
      if (result.error === 'outside_booking_window') {
        return sendError(res, 400, 'outside_booking_window', 'Choose a date within the service booking window.');
      }
      if (result.error === 'invalid_options') {
        return sendError(res, 400, 'invalid_options', 'Select valid service options.');
      }
      if (result.error || !result.settings) {
        return sendError(res, 409, 'service_not_bookable', 'This service is not configured for direct booking.');
      }
      return res.json({
        service: { id: service.id, title: service.title, deliveryMethod: service.delivery_method },
        date,
        timeZone: result.settings.timeZone,
        durationMinutes: result.durationMinutes,
        slots: result.slots,
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/marketplace/services/:id/bookings', authenticate, async (req, res, next) => {
    try {
      const customerId = req.auth.userId;
      const [roles] = await pool.query(
        'SELECT role FROM user_roles WHERE user_id = ? AND role = ? LIMIT 1',
        [customerId, 'customer']
      );
      if (!roles.length) return sendError(res, 403, 'customer_role_required', 'Choose a customer account to book a service.');

      const body = req.body || {};
      const idempotencyKey = req.get?.('idempotency-key') || body.idempotencyKey;
      if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
        return sendError(res, 400, 'idempotency_key_required', 'A valid booking request key is required.');
      }
      const startsAt = parseDateTime(body.startsAt);
      if (!startsAt) return sendError(res, 400, 'invalid_start_time', 'Choose an available appointment time.');
      const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
      const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
      const notes = body.customerNotes === undefined || body.customerNotes === null
        ? null
        : String(body.customerNotes).trim();
      if (!customerName || customerName.length > 160 || !PHONE_PATTERN.test(customerPhone)) {
        return sendError(res, 400, 'invalid_contact_details', 'Enter a valid contact name and phone number.');
      }
      if (notes && notes.length > 2000) return sendError(res, 400, 'invalid_notes', 'Notes must be 2,000 characters or fewer.');

      const packageIndex = body.packageIndex === undefined || body.packageIndex === null
        ? null
        : Number(body.packageIndex);
      const addonIndexes = body.addonIndexes === undefined ? [] : body.addonIndexes;
      if (
        (packageIndex !== null && !Number.isInteger(packageIndex)) ||
        !Array.isArray(addonIndexes) ||
        addonIndexes.some((index) => !Number.isInteger(index)) ||
        new Set(addonIndexes).size !== addonIndexes.length
      ) {
        return sendError(res, 400, 'invalid_options', 'Select valid service options.');
      }
      const requestFields = {
        serviceId: req.params.id,
        startsAt: startsAt.toISOString(),
        packageIndex,
        addonIndexes,
        deliveryMethod: body.deliveryMethod,
        serviceLocation: body.serviceLocation || null,
        customerName,
        customerPhone,
        customerNotes: notes,
      };
      const requestHash = createHash('sha256').update(JSON.stringify(requestFields)).digest('hex');
      let createdBookingId;
      let idempotentReplay = false;

      await withTransaction(pool, async (connection) => {
        const [existingRows] = await connection.query(
          `SELECT id, request_hash FROM service_bookings
            WHERE customer_user_id = ? AND idempotency_key = ? LIMIT 1`,
          [customerId, idempotencyKey]
        );
        if (existingRows.length) {
          if (existingRows[0].request_hash !== requestHash) {
            const error = new Error('Booking key was already used for a different request.');
            error.code = 'IDEMPOTENCY_CONFLICT';
            throw error;
          }
          createdBookingId = existingRows[0].id;
          idempotentReplay = true;
          return;
        }

        const service = await loadService(connection, req.params.id, { lock: true });
        if (!service || !isPublicService(service)) {
          const error = new Error('This service is no longer available.');
          error.code = 'SERVICE_UNAVAILABLE';
          throw error;
        }
        const settings = bookingSettings(service);
        if (!settings.bookable) {
          const error = new Error('This service is not configured for direct booking.');
          error.code = 'SERVICE_NOT_BOOKABLE';
          throw error;
        }
        if (body.deliveryMethod !== service.delivery_method) {
          const error = new Error('Choose the delivery method configured for this service.');
          error.code = 'INVALID_DELIVERY_METHOD';
          throw error;
        }
        const serviceLocation = typeof body.serviceLocation === 'string'
          ? body.serviceLocation.trim()
          : '';
        if (
          ['customer_location', 'hybrid'].includes(service.delivery_method) &&
          (!serviceLocation || serviceLocation.length > 500)
        ) {
          const error = new Error('Enter the appointment address or service location.');
          error.code = 'INVALID_SERVICE_LOCATION';
          throw error;
        }
        if (serviceLocation && ['customer_location', 'hybrid'].includes(service.delivery_method)) {
          const [coverage] = await connection.query(
            'SELECT city FROM service_locations WHERE service_id = ?',
            [service.id]
          );
          if (coverage.length && !coverage.some((item) =>
            addressContainsLocationPhrase(serviceLocation, item.city)
          )) {
            const error = new Error('The address must be within the provider service area.');
            error.code = 'OUTSIDE_SERVICE_AREA';
            throw error;
          }
        }
        if (!['customer_location', 'hybrid'].includes(service.delivery_method) && serviceLocation) {
          const error = new Error('A location is not required for this delivery method.');
          error.code = 'INVALID_SERVICE_LOCATION';
          throw error;
        }

        const slot = await requireRequestedSlot(connection, service, startsAt, {
          packageIndex,
          addonIndexes,
        });
        if (!slot) {
          const error = new Error('This appointment time is no longer available.');
          error.code = 'SLOT_UNAVAILABLE';
          throw error;
        }

        const id = randomUUID();
        await connection.query(
          `INSERT INTO service_bookings (
             id, service_id, customer_user_id, provider_user_id, provider_role,
             idempotency_key, request_hash, starts_at, ends_at, busy_until, time_zone,
             delivery_method, service_location, customer_name, customer_phone, customer_notes,
             selected_options, price_amount, price_currency, status
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_confirmation')`,
          [
            id,
            service.id,
            customerId,
            service.provider_user_id,
            service.provider_role,
            idempotencyKey,
            requestHash,
            utcSqlDateTime(startsAt),
            utcSqlDateTime(new Date(slot.endsAt)),
            utcSqlDateTime(slot.busyUntil || addMinutes(new Date(slot.endsAt), settings.bufferMinutes)),
            settings.timeZone,
            service.delivery_method,
            serviceLocation || null,
            customerName,
            customerPhone,
            notes,
            JSON.stringify({
              packageIndex,
              addonIndexes,
              durationMinutes: slot.durationMinutes,
            }),
            slot.price.totalAmount,
            slot.price.currency,
          ]
        );
        await insertSlotClaims(
          connection,
          service.provider_user_id,
          id,
          startsAt,
          slot.busyUntil || addMinutes(new Date(slot.endsAt), settings.bufferMinutes)
        );
        await connection.query(
          `INSERT INTO service_booking_status_history
             (id, booking_id, from_status, to_status, actor_user_id, reason)
           VALUES (?, ?, NULL, 'pending_confirmation', ?, 'Customer booking request')`,
          [randomUUID(), id, customerId]
        );
        await appendBookingEvent(connection, id, 'booking.created', {
          serviceId: service.id,
          providerUserId: service.provider_user_id,
        });
        await enqueueUserNotification(connection, {
          userId: service.provider_user_id,
          category: 'bookings',
          eventType: 'booking.requested',
          title: 'New booking request',
          body: 'A customer requested an appointment for your service.',
          targetType: 'booking',
          targetId: id,
          targetUrl: '/service-bookings',
          dedupeKey: `booking-created:${id}`,
        });
        createdBookingId = id;
      });

      const [bookingRows] = await pool.query(
        `SELECT b.*, s.title AS service_title
           FROM service_bookings b JOIN services s ON s.id = b.service_id
          WHERE b.id = ? AND b.customer_user_id = ? LIMIT 1`,
        [createdBookingId, customerId]
      );
      return res.status(idempotentReplay ? 200 : 201).json({
        booking: mapBooking(bookingRows[0]),
        idempotentReplay,
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        const idempotencyKey = req.get?.('idempotency-key') || req.body?.idempotencyKey;
        if (typeof idempotencyKey === 'string') {
          const [existing] = await pool.query(
            `SELECT id, request_hash FROM service_bookings
              WHERE customer_user_id = ? AND idempotency_key = ? LIMIT 1`,
            [req.auth.userId, idempotencyKey]
          );
          if (existing.length) {
            if (existing[0].request_hash !== createHash('sha256').update(JSON.stringify({
              serviceId: req.params.id,
              startsAt: parseDateTime(req.body?.startsAt)?.toISOString(),
              packageIndex: req.body?.packageIndex === undefined || req.body?.packageIndex === null
                ? null
                : Number(req.body.packageIndex),
              addonIndexes: req.body?.addonIndexes === undefined ? [] : req.body.addonIndexes,
              deliveryMethod: req.body?.deliveryMethod,
              serviceLocation: req.body?.serviceLocation || null,
              customerName: typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : '',
              customerPhone: typeof req.body?.customerPhone === 'string' ? req.body.customerPhone.trim() : '',
              customerNotes: req.body?.customerNotes === undefined || req.body?.customerNotes === null
                ? null
                : String(req.body.customerNotes).trim(),
            })).digest('hex')) {
              return sendError(res, 409, 'idempotency_conflict', 'Booking key was already used for a different request.');
            }
            const [bookingRows] = await pool.query(
              `SELECT b.*, s.title AS service_title
                 FROM service_bookings b JOIN services s ON s.id = b.service_id
                WHERE b.id = ? AND b.customer_user_id = ? LIMIT 1`,
              [existing[0].id, req.auth.userId]
            );
            if (bookingRows.length) {
              return res.status(200).json({ booking: mapBooking(bookingRows[0]), idempotentReplay: true });
            }
          }
        }
        return sendError(res, 409, 'slot_unavailable', 'This appointment time was just booked. Choose another available time.');
      }
      const mapped = {
        IDEMPOTENCY_CONFLICT: [409, 'idempotency_conflict', 'Booking key was already used for a different request.'],
        SERVICE_UNAVAILABLE: [409, 'service_unavailable', 'This service is no longer available.'],
        SERVICE_NOT_BOOKABLE: [409, 'service_not_bookable', 'This service is not configured for direct booking.'],
        INVALID_DELIVERY_METHOD: [400, 'invalid_delivery_method', 'Choose the delivery method configured for this service.'],
        INVALID_SERVICE_LOCATION: [400, 'invalid_service_location', 'Enter a valid location for this delivery method.'],
        OUTSIDE_SERVICE_AREA: [400, 'outside_service_area', 'The address must be within the provider service area.'],
        SLOT_UNAVAILABLE: [409, 'slot_unavailable', 'This appointment time is no longer available.'],
      }[error.code];
      if (mapped) return sendError(res, mapped[0], mapped[1], mapped[2]);
      return next(error);
    }
  });

  router.get('/marketplace/bookings', authenticate, async (req, res, next) => {
    try {
      const view = req.query.view === 'provider' ? 'provider' : 'customer';
      if (req.query.view && !['provider', 'customer'].includes(String(req.query.view))) {
        return sendError(res, 400, 'invalid_view', 'Select customer or provider bookings.');
      }
      const page = parsePositiveInteger(req.query.page, 1, 100000);
      const limit = parsePositiveInteger(req.query.limit, 20, 50);
      const offset = (page - 1) * limit;
      const params = [req.auth.userId];
      let where = view === 'customer' ? 'WHERE b.customer_user_id = ?' : 'WHERE b.provider_user_id = ?';
      if (view === 'provider' && req.query.role) {
        const role = String(req.query.role);
        if (!['professional', 'business'].includes(role)) {
          return sendError(res, 400, 'invalid_role', 'Choose a valid provider role.');
        }
        const [roles] = await pool.query(
          'SELECT role FROM user_roles WHERE user_id = ? AND role = ? LIMIT 1',
          [req.auth.userId, role]
        );
        if (!roles.length) return sendError(res, 403, 'forbidden_role', 'You do not have this provider role.');
        where += ' AND b.provider_role = ?';
        params.push(role);
      }
      for (const key of ['from', 'to']) {
        if (req.query[key] !== undefined && !isValidBookingDate(String(req.query[key]))) {
          return sendError(res, 400, 'invalid_date_filter', 'Date filters must use YYYY-MM-DD format.');
        }
      }
      if (req.query.from) {
        where += ' AND b.starts_at >= ?';
        params.push(`${req.query.from} 00:00:00.000`);
      }
      if (req.query.to) {
        where += ' AND b.starts_at < DATE_ADD(?, INTERVAL 1 DAY)';
        params.push(`${req.query.to} 00:00:00.000`);
      }
      if (req.query.status) {
        where += ' AND b.status = ?';
        params.push(String(req.query.status));
      }
      const [rows] = await pool.query(
        `SELECT b.*, s.title AS service_title
           FROM service_bookings b JOIN services s ON s.id = b.service_id
          ${where}
          ORDER BY b.starts_at DESC
          LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );
      const [countRows] = await pool.query(
        `SELECT COUNT(*) AS total FROM service_bookings b ${where}`,
        params
      );
      const total = Number(countRows[0]?.total || 0);
      return res.json({
        bookings: rows.map(mapBooking),
        pagination: { page, limit, total, hasMore: offset + rows.length < total },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/marketplace/services/:id/booking-blocked-dates', authenticate, async (req, res, next) => {
    try {
      const date = typeof req.query.date === 'string' ? req.query.date : '';
      if (!isValidBookingDate(date)) return sendError(res, 400, 'invalid_date', 'Choose a valid date.');
      const [rows] = await pool.query(
        `SELECT e.is_blocked
           FROM services s
           LEFT JOIN service_availability_exceptions e
             ON e.service_id = s.id AND e.exception_date = ?
          WHERE s.id = ? AND s.provider_user_id = ? LIMIT 1`,
        [date, req.params.id, req.auth.userId]
      );
      if (!rows.length) return sendError(res, 404, 'service_not_found', 'Owned service was not found.');
      return res.json({ date, blocked: Boolean(rows[0].is_blocked) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/marketplace/services/:id/booking-blocked-dates', authenticate, async (req, res, next) => {
    try {
      const date = typeof req.body?.date === 'string' ? req.body.date : '';
      if (!isValidBookingDate(date)) return sendError(res, 400, 'invalid_date', 'Choose a valid date.');
      const role = typeof req.body?.role === 'string' ? req.body.role : '';
      if (!['professional', 'business'].includes(role)) {
        return sendError(res, 400, 'invalid_role', 'Choose a valid provider role.');
      }
      const [result] = await pool.query(
        `INSERT INTO service_availability_exceptions
           (id, service_id, exception_date, is_blocked, note, created_by_user_id)
         SELECT ?, s.id, ?, TRUE, ?, ?
           FROM services s
          WHERE s.id = ? AND s.provider_user_id = ? AND s.provider_role = ?
         ON DUPLICATE KEY UPDATE is_blocked = TRUE, note = VALUES(note),
           created_by_user_id = VALUES(created_by_user_id), updated_at = CURRENT_TIMESTAMP`,
        [
          randomUUID(),
          date,
          typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 240) || null : null,
          req.auth.userId,
          req.params.id,
          req.auth.userId,
          role,
        ]
      );
      if (!result.affectedRows) return sendError(res, 404, 'service_not_found', 'Owned service was not found.');
      return res.status(201).json({ blocked: true, serviceId: req.params.id, date });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/marketplace/services/:id/booking-blocked-dates/:date', authenticate, async (req, res, next) => {
    try {
      if (!isValidBookingDate(req.params.date)) return sendError(res, 400, 'invalid_date', 'Choose a valid date.');
      const [result] = await pool.query(
        `DELETE e FROM service_availability_exceptions e
          JOIN services s ON s.id = e.service_id
         WHERE e.service_id = ? AND e.exception_date = ? AND s.provider_user_id = ?`,
        [req.params.id, req.params.date, req.auth.userId]
      );
      if (!result.affectedRows) return sendError(res, 404, 'blocked_date_not_found', 'Blocked date was not found.');
      return res.json({ removed: true, date: req.params.date });
    } catch (error) {
      return next(error);
    }
  });

  router.patch('/marketplace/bookings/:id', authenticate, async (req, res, next) => {
    try {
      const actorId = req.auth.userId;
      const action = req.body?.action;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1000) || null : null;
      await withTransaction(pool, async (connection) => {
        const booking = await loadBooking(connection, req.params.id, true);
        if (!booking) {
          const error = new Error('Booking was not found.');
          error.code = 'BOOKING_NOT_FOUND';
          throw error;
        }
        const isCustomer = booking.customer_user_id === actorId;
        const isProvider = booking.provider_user_id === actorId;
        if (!isCustomer && !isProvider) {
          const error = new Error('Booking was not found.');
          error.code = 'BOOKING_NOT_FOUND';
          throw error;
        }
        if (isProvider) {
          const [roles] = await connection.query(
            'SELECT role FROM user_roles WHERE user_id = ? AND role = ? LIMIT 1',
            [actorId, booking.provider_role]
          );
          if (!roles.length) {
            const error = new Error('Provider role is no longer active.');
            error.code = 'FORBIDDEN_ROLE';
            throw error;
          }
        }
        const currentStart = readUtcDateTime(booking.starts_at);
        if (isCustomer && action === 'cancel') {
          if (!['pending_confirmation', 'confirmed'].includes(booking.status) ||
              !currentStart || currentStart.getTime() <= Date.now()) {
            const error = new Error('This booking can no longer be cancelled.');
            error.code = 'INVALID_BOOKING_TRANSITION';
            throw error;
          }
          await connection.query('DELETE FROM service_booking_slot_claims WHERE booking_id = ?', [booking.id]);
          await changeBookingStatus(connection, booking, 'cancelled', actorId, reason);
        } else if (isProvider && action === 'accept' && booking.status === 'pending_confirmation') {
          await changeBookingStatus(connection, booking, 'confirmed', actorId, reason);
        } else if (isProvider && action === 'reject' && booking.status === 'pending_confirmation') {
          await connection.query('DELETE FROM service_booking_slot_claims WHERE booking_id = ?', [booking.id]);
          await changeBookingStatus(connection, booking, 'rejected', actorId, reason);
        } else if (isProvider && action === 'start' && booking.status === 'confirmed') {
          await changeBookingStatus(connection, booking, 'in_progress', actorId, reason);
        } else if (isProvider && action === 'complete' && booking.status === 'in_progress') {
          await changeBookingStatus(connection, booking, 'completed', actorId, reason);
        } else if (isProvider && action === 'no_show' && booking.status === 'confirmed') {
          await changeBookingStatus(connection, booking, 'no_show', actorId, reason);
        } else if (
          isCustomer &&
          action === 'request_reschedule' &&
          booking.status === 'confirmed'
        ) {
          const requestedStart = parseDateTime(req.body?.requestedStartsAt);
          if (!requestedStart) {
            const error = new Error('Choose a valid requested appointment time.');
            error.code = 'INVALID_RESCHEDULE_TIME';
            throw error;
          }
          const service = await loadService(connection, booking.service_id, { lock: true });
          const options = parseJson(booking.selected_options, {});
          const slot = await requireRequestedSlot(connection, service, requestedStart, options, booking.id);
          if (!slot) {
            const error = new Error('The requested appointment time is unavailable.');
            error.code = 'SLOT_UNAVAILABLE';
            throw error;
          }
          await insertSlotClaims(connection, booking.provider_user_id, booking.id, requestedStart, slot.busyUntil, { allowOwn: true });
          await connection.query(
            'UPDATE service_bookings SET requested_starts_at = ? WHERE id = ?',
            [utcSqlDateTime(requestedStart), booking.id]
          );
          await changeBookingStatus(connection, booking, 'reschedule_requested', actorId, reason);
        } else if (
          isProvider &&
          action === 'propose_reschedule' &&
          booking.status === 'confirmed'
        ) {
          const proposedStart = parseDateTime(req.body?.requestedStartsAt);
          if (!proposedStart) {
            const error = new Error('Choose a valid proposed appointment time.');
            error.code = 'INVALID_RESCHEDULE_TIME';
            throw error;
          }
          const service = await loadService(connection, booking.service_id, { lock: true });
          const options = parseJson(booking.selected_options, {});
          const slot = await requireRequestedSlot(connection, service, proposedStart, options, booking.id);
          if (!slot) {
            const error = new Error('The proposed appointment time is unavailable.');
            error.code = 'SLOT_UNAVAILABLE';
            throw error;
          }
          await insertSlotClaims(connection, booking.provider_user_id, booking.id, proposedStart, slot.busyUntil, { allowOwn: true });
          await connection.query(
            'UPDATE service_bookings SET requested_starts_at = ? WHERE id = ?',
            [utcSqlDateTime(proposedStart), booking.id]
          );
          await changeBookingStatus(connection, booking, 'reschedule_proposed', actorId, reason);
        } else if (
          isProvider &&
          action === 'accept_reschedule' &&
          booking.status === 'reschedule_requested'
        ) {
          const requestedStart = readUtcDateTime(booking.requested_starts_at);
          const service = await loadService(connection, booking.service_id, { lock: true });
          const options = parseJson(booking.selected_options, {});
          const slot = requestedStart &&
            await requireRequestedSlot(connection, service, requestedStart, options, booking.id);
          if (!slot) {
            const error = new Error('The requested appointment time is no longer available.');
            error.code = 'SLOT_UNAVAILABLE';
            throw error;
          }
          await connection.query('DELETE FROM service_booking_slot_claims WHERE booking_id = ?', [booking.id]);
          await insertSlotClaims(connection, booking.provider_user_id, booking.id, requestedStart, slot.busyUntil);
          await connection.query(
            `UPDATE service_bookings
                SET starts_at = ?, ends_at = ?, busy_until = ?, requested_starts_at = NULL
              WHERE id = ?`,
            [
              utcSqlDateTime(requestedStart),
              utcSqlDateTime(new Date(slot.endsAt)),
              utcSqlDateTime(slot.busyUntil),
              booking.id,
            ]
          );
          await changeBookingStatus(connection, booking, 'confirmed', actorId, reason);
        } else if (
          isCustomer &&
          action === 'accept_reschedule' &&
          booking.status === 'reschedule_proposed'
        ) {
          const proposedStart = readUtcDateTime(booking.requested_starts_at);
          const service = await loadService(connection, booking.service_id, { lock: true });
          const options = parseJson(booking.selected_options, {});
          const slot = proposedStart &&
            await requireRequestedSlot(connection, service, proposedStart, options, booking.id);
          if (!slot) {
            const error = new Error('The proposed appointment time is no longer available.');
            error.code = 'SLOT_UNAVAILABLE';
            throw error;
          }
          await connection.query('DELETE FROM service_booking_slot_claims WHERE booking_id = ?', [booking.id]);
          await insertSlotClaims(connection, booking.provider_user_id, booking.id, proposedStart, slot.busyUntil);
          await connection.query(
            `UPDATE service_bookings
                SET starts_at = ?, ends_at = ?, busy_until = ?, requested_starts_at = NULL
              WHERE id = ?`,
            [
              utcSqlDateTime(proposedStart),
              utcSqlDateTime(new Date(slot.endsAt)),
              utcSqlDateTime(slot.busyUntil),
              booking.id,
            ]
          );
          await changeBookingStatus(connection, booking, 'confirmed', actorId, reason);
        } else if (
          ((isCustomer && action === 'reject_reschedule' && booking.status === 'reschedule_proposed') ||
           (isProvider && action === 'reject_reschedule' && booking.status === 'reschedule_requested'))
        ) {
          const [oldClaims] = await connection.query(
            `SELECT slot_start_utc FROM service_booking_slot_claims
              WHERE booking_id = ?`,
            [booking.id]
          );
          const settingsService = await loadService(connection, booking.service_id);
          const settings = bookingSettings(settingsService);
          const options = parseJson(booking.selected_options, {});
          const duration = durationInMinutes(
            settingsService,
            options.packageIndex ?? null,
            options.addonIndexes || []
          );
          const oldBusyUntil = addMinutes(currentStart, duration + settings.bufferMinutes);
          const preserve = new Set(slotClaimStarts(currentStart, oldBusyUntil).map((date) => date.getTime()));
          for (const claim of oldClaims) {
            const claimDate = readUtcDateTime(claim.slot_start_utc);
            if (claimDate && !preserve.has(claimDate.getTime())) {
              await connection.query(
                `DELETE FROM service_booking_slot_claims
                  WHERE provider_user_id = ? AND slot_start_utc = ? AND booking_id = ?`,
                [booking.provider_user_id, utcSqlDateTime(claimDate), booking.id]
              );
            }
          }
          await connection.query(
            'UPDATE service_bookings SET requested_starts_at = NULL WHERE id = ?',
            [booking.id]
          );
          await changeBookingStatus(connection, booking, 'confirmed', actorId, reason);
        } else {
          const error = new Error('That booking action is not allowed in its current state.');
          error.code = 'INVALID_BOOKING_TRANSITION';
          throw error;
        }

      });

      const [rows] = await pool.query(
        `SELECT b.*, s.title AS service_title
           FROM service_bookings b JOIN services s ON s.id = b.service_id
          WHERE b.id = ? AND (b.customer_user_id = ? OR b.provider_user_id = ?) LIMIT 1`,
        [req.params.id, actorId, actorId]
      );
      return res.json({ booking: mapBooking(rows[0]) });
    } catch (error) {
      const mapped = {
        BOOKING_NOT_FOUND: [404, 'booking_not_found', 'Booking was not found.'],
        FORBIDDEN_ROLE: [403, 'forbidden_role', 'Provider role is no longer active.'],
        INVALID_BOOKING_TRANSITION: [409, 'invalid_booking_transition', 'That booking action is not allowed in its current state.'],
        INVALID_RESCHEDULE_TIME: [400, 'invalid_reschedule_time', 'Choose a valid appointment time.'],
        SLOT_UNAVAILABLE: [409, 'slot_unavailable', 'That appointment time is no longer available.'],
      }[error.code];
      if (mapped) return sendError(res, mapped[0], mapped[1], mapped[2]);
      if (error.code === 'ER_DUP_ENTRY') {
        return sendError(res, 409, 'slot_unavailable', 'That appointment time was just booked.');
      }
      return next(error);
    }
  });
}
