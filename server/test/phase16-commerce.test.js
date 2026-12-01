import test from 'node:test';
import assert from 'node:assert/strict';
import { expirePendingCommerceOrders, registerCommerceRoutes } from '../src/commerce-routes.js';
import { createApp } from '../src/app.js';

function routeCaller(pool, paymentProvider = null) {
  const handlers = new Map();
  const router = {};
  for (const method of ['get', 'post', 'patch', 'delete']) {
    router[method] = (path, ...callbacks) => handlers.set(`${method.toUpperCase()} ${path}`, callbacks);
  }
  registerCommerceRoutes(router, {
    pool,
    authenticate: (req, res, next) => next(),
    paymentProvider,
  });
  return async (method, path, input = {}) => {
    const callbacks = handlers.get(`${method.toUpperCase()} ${path}`);
    assert.ok(callbacks, `Expected route ${method.toUpperCase()} ${path}`);
    const response = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    const request = {
      auth: { userId: 'customer-1' },
      params: {},
      query: {},
      body: {},
      get(name) { return this.headers?.[name.toLowerCase()] || ''; },
      ...input,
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

function productRow({ seller = 'shop-1' } = {}) {
  return {
    id: 'product-1',
    seller_user_id: seller,
    status: 'published',
    is_active: 1,
    listing_status: 'published',
    listing_is_public: 1,
    listing_visibility: 'public',
    business_listing_status: null,
    business_listing_is_public: null,
    business_listing_visibility: null,
    shop_settings: '{}',
    delivery_options: '{}',
    stock_quantity: 8,
    price: 20,
    currency: 'INR',
  };
}

test('Phase 16 rejects adding another seller product to a single-seller cart', async () => {
  const pool = {
    async query(sql) {
      assert.match(sql, /SELECT role FROM user_roles/);
      return [[{ role: 'customer' }]];
    },
    async getConnection() {
      return {
        async query(sql) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('INSERT IGNORE INTO commerce_carts')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT id, customer_user_id, seller_user_id')) {
            return [[{ id: 'cart-1', seller_user_id: 'another-shop' }]];
          }
          if (normalized.startsWith('SELECT p.*')) return [[productRow()]];
          throw new Error(`Unexpected SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() { throw new Error('Conflicting cart must not commit.'); },
        async rollback() {},
        release() {},
      };
    },
  };
  const call = routeCaller(pool);
  const response = await call('POST', '/marketplace/cart/items', {
    body: { productId: 'product-1', quantity: 1 },
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.body.code, 'single_seller_cart');
});

test('Phase 16 requires an explicit active variant when a product has variants', async () => {
  const pool = {
    async query(sql) {
      assert.match(sql, /SELECT role FROM user_roles/);
      return [[{ role: 'customer' }]];
    },
    async getConnection() {
      return {
        async query(sql) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('INSERT IGNORE INTO commerce_carts')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT id, customer_user_id, seller_user_id')) {
            return [[{ id: 'cart-1', seller_user_id: null }]];
          }
          if (normalized.startsWith('SELECT p.*')) return [[productRow()]];
          if (normalized.startsWith('SELECT COUNT(*) AS count FROM product_variants')) {
            return [[{ count: 2 }]];
          }
          throw new Error(`Unexpected SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() { throw new Error('Invalid variant selection must not commit.'); },
        async rollback() {},
        release() {},
      };
    },
  };
  const response = await routeCaller(pool)('POST', '/marketplace/cart/items', {
    body: { productId: 'product-1', quantity: 1 },
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.code, 'variant_required');
});

test('Phase 16 rejects client-supplied prices instead of accepting a tampered total', async () => {
  const pool = {
    async query(sql) {
      assert.match(sql, /SELECT role FROM user_roles/);
      return [[{ role: 'customer' }]];
    },
  };
  const response = await routeCaller(pool)('POST', '/marketplace/orders', {
    body: { total: 0, fulfillmentMethod: 'pickup' },
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.code, 'unsupported_price_override');
});

test('Phase 16 checkout locks the cart and uses current reads for idempotency and cart contents', async () => {
  const lockingReads = [];
  const pool = {
    async query(sql) {
      assert.match(sql, /SELECT role FROM user_roles/);
      return [[{ role: 'customer' }]];
    },
    async getConnection() {
      return {
        async query(sql) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('SELECT id, request_hash, cart_fingerprint FROM commerce_orders')) {
            lockingReads.push(normalized);
            return [[]];
          }
          if (normalized.startsWith('SELECT id, customer_user_id, seller_user_id FROM commerce_carts')) {
            return [[{ id: 'cart-1', seller_user_id: 'shop-1' }]];
          }
          if (normalized.startsWith('SELECT id FROM commerce_carts WHERE id = ? FOR UPDATE')) return [[]];
          if (normalized.startsWith('SELECT product_id, variant_key, quantity FROM commerce_cart_items')) {
            lockingReads.push(normalized);
            return [[]];
          }
          throw new Error(`Unexpected checkout SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() { throw new Error('Empty checkout must not commit.'); },
        async rollback() {},
        release() {},
      };
    },
  };
  const response = await routeCaller(pool)('POST', '/marketplace/orders', {
    headers: { 'idempotency-key': 'checkout-test-key-1' },
    body: {
      fulfillmentMethod: 'pickup',
      pickupLocationId: 'location-1',
      contactName: 'Casey Customer',
      contactPhone: '+1 555 555 5555',
    },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.code, 'empty_cart');
  assert.equal(lockingReads.length, 3);
  assert.match(lockingReads[1], /LIMIT 1 FOR UPDATE$/);
  assert.match(lockingReads[2], /ORDER BY product_id, variant_key FOR UPDATE$/);
});

test('Phase 16 hides order details from unrelated accounts', async () => {
  const pool = {
    async query(sql) {
      assert.match(sql, /SELECT customer_user_id, seller_user_id FROM commerce_orders/);
      return [[{ customer_user_id: 'customer-2', seller_user_id: 'shop-1' }]];
    },
  };
  const response = await routeCaller(pool)('GET', '/marketplace/orders/:id', {
    params: { id: 'order-1' },
  });
  assert.equal(response.statusCode, 404);
  assert.equal(response.body.code, 'order_not_found');
});

test('Phase 16 seller inbox queries are scoped to the authenticated shop owner', async () => {
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT role FROM user_roles')) return [[{ role: 'business' }]];
      if (sql.includes('JOIN commerce_seller_orders')) {
        assert.match(sql, /so\.seller_user_id = \?/);
        assert.equal(params[0], 'shop-1');
        return [[]];
      }
      if (sql.includes('SELECT COUNT(*) AS total FROM commerce_seller_orders')) {
        assert.match(sql, /seller_user_id = \?/);
        assert.equal(params[0], 'shop-1');
        return [[{ total: 0 }]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  const response = await routeCaller(pool)('GET', '/business/orders', {
    auth: { userId: 'shop-1' },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.orders, []);
});

test('Phase 16 rejects actions on another customer order', async () => {
  const pool = {
    async query(sql) {
      assert.match(sql, /SELECT role FROM user_roles/);
      return [[{ role: 'customer' }]];
    },
    async getConnection() {
      return {
        async query(sql) {
          assert.match(sql, /customer_user_id = \? LIMIT 1 FOR UPDATE/);
          return [[]];
        },
        async beginTransaction() {},
        async commit() { throw new Error('Unauthorized update must not commit.'); },
        async rollback() {},
        release() {},
      };
    },
  };
  const response = await routeCaller(pool)('PATCH', '/marketplace/orders/:id', {
    params: { id: 'order-2' },
    body: { action: 'cancel' },
  });
  assert.equal(response.statusCode, 404);
  assert.equal(response.body.code, 'order_not_found');
});

test('Phase 16 does not accept a payment webhook without a verified provider', async () => {
  const response = await routeCaller({})('POST', '/marketplace/payments/webhook');
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'payment_provider_not_configured');
});

test('Phase 16 rejects unverified provider events without changing order state', async () => {
  let databaseTouched = false;
  const response = await routeCaller({
    async query() {
      databaseTouched = true;
      throw new Error('An unverified event must not touch the database.');
    },
  }, {
    async verifyWebhook() {
      return {
        verified: false,
        provider: 'example',
        eventId: 'evt-1',
        orderId: 'order-1',
        type: 'payment.succeeded',
      };
    },
  })('POST', '/marketplace/payments/webhook');
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.code, 'invalid_payment_webhook');
  assert.equal(databaseTouched, false);
});

test('Phase 16 payment verifier receives the exact webhook request bytes', async (t) => {
  const payload = '{"event":"payment.succeeded", "id":"event-raw"}';
  let receivedRawBody = null;
  const config = {
    jwtSecret: 'test-secret-that-is-long-enough-for-hmac',
    jwtIssuer: 'test-issuer',
    jwtAudience: 'test-audience',
    corsOrigins: [],
    email: { user: 'test@example.com', appPassword: 'test-password' },
    b2: {},
    marketplace: { businessProjectProposalsEnabled: false },
    moderation: { requireReviewTypes: [] },
    notifications: { pushEnabled: false, tokenEncryptionKey: 'test-encryption-key' },
    paymentProviderAdapter: {
      async verifyWebhook(request) {
        receivedRawBody = request.rawBody;
        return { verified: false };
      },
    },
  };
  const app = createApp({ pool: { async query() { throw new Error('Unverified events must not access the database.'); } }, config });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/marketplace/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
  });

  assert.equal(response.status, 401);
  assert.ok(Buffer.isBuffer(receivedRawBody));
  assert.equal(receivedRawBody.toString('utf8'), payload);
});

test('Phase 16 confirms matching verified payments once and rejects amount mismatches', async () => {
  const state = {
    order: {
      id: 'order-1',
      status: 'pending_payment',
      payment_status: 'pending',
      total_amount: '20.00',
      currency: 'INR',
      customer_user_id: 'customer-1',
      seller_user_id: 'shop-1',
    },
    eventIds: new Set(),
    sellerOrderStatus: 'pending_payment',
    history: [],
    paymentRows: [],
  };
  const pool = {
    async getConnection() {
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('SELECT id FROM commerce_payment_events')) {
            return [state.eventIds.has(params[1]) ? [{ id: 'event-row-1' }] : []];
          }
          if (normalized.startsWith('SELECT * FROM commerce_orders')) return [[state.order]];
          if (normalized.startsWith('INSERT INTO commerce_payment_events')) {
            state.eventIds.add(params[2]);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO commerce_payments')) {
            state.paymentRows.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('SELECT id FROM commerce_seller_orders')) {
            return [[{ id: 'seller-order-1' }]];
          }
          if (normalized.startsWith('UPDATE commerce_orders')) {
            state.order.status = 'confirmed';
            state.order.payment_status = 'paid';
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('UPDATE commerce_seller_orders')) {
            state.sellerOrderStatus = 'confirmed';
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO commerce_order_status_history')) {
            state.history.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO notifications')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
          throw new Error(`Unexpected payment webhook SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  let event = {
    verified: true,
    provider: 'test-provider',
    eventId: 'event-1',
    orderId: 'order-1',
    paymentId: 'payment-1',
    type: 'payment.succeeded',
    amount: 19.99,
    currency: 'INR',
  };
  const call = routeCaller(pool, { async verifyWebhook() { return event; } });

  const mismatch = await call('POST', '/marketplace/payments/webhook');
  assert.equal(mismatch.statusCode, 409);
  assert.equal(mismatch.body.code, 'payment_amount_mismatch');
  assert.equal(state.order.status, 'pending_payment');
  assert.equal(state.eventIds.size, 0);

  event = { ...event, eventId: 'event-2', amount: 20 };
  const confirmed = await call('POST', '/marketplace/payments/webhook');
  assert.equal(confirmed.statusCode, 200);
  assert.equal(state.order.status, 'confirmed');
  assert.equal(state.order.payment_status, 'paid');
  assert.equal(state.sellerOrderStatus, 'confirmed');
  assert.equal(state.history.length, 1);
  assert.equal(state.paymentRows.length, 1);

  const duplicate = await call('POST', '/marketplace/payments/webhook');
  assert.equal(duplicate.statusCode, 200);
  assert.equal(state.history.length, 1);
  assert.equal(state.paymentRows.length, 1);
});

test('Phase 16 expiry restores reserved inventory and records automatic cancellation', async () => {
  const state = {
    stock: 2,
    orderStatus: 'pending_payment',
    paymentStatus: 'pending',
    sellerOrderStatus: 'pending_payment',
    histories: [],
    expired: false,
  };
  const pool = {
    async query(sql) {
      if (sql.includes('SELECT id FROM commerce_orders')) {
        return [state.expired ? [] : [{ id: 'order-1' }]];
      }
      throw new Error(`Unexpected pool SQL: ${sql}`);
    },
    async getConnection() {
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('INSERT INTO notifications')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
          if (normalized.startsWith('SELECT * FROM commerce_orders')) {
            return [state.expired ? [] : [{
              id: 'order-1',
              status: state.orderStatus,
              customer_user_id: 'customer-1',
              seller_user_id: 'shop-1',
            }]];
          }
          if (normalized.startsWith('SELECT id FROM commerce_seller_orders')) {
            return [[{ id: 'seller-order-1' }]];
          }
          if (normalized.startsWith('SELECT product_id, variant_id, quantity FROM commerce_order_items')) {
            return [[{ product_id: 'product-1', variant_id: null, quantity: 3 }]];
          }
          if (normalized.startsWith('UPDATE products SET stock_quantity = stock_quantity +')) {
            state.stock += Number(params[0]);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('SELECT stock_quantity FROM products')) {
            return [[{ stock_quantity: state.stock }]];
          }
          if (normalized.startsWith('UPDATE products SET stock_status')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('INSERT INTO commerce_inventory_movements')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('UPDATE commerce_orders SET status')) {
            state.orderStatus = params[0];
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('UPDATE commerce_seller_orders SET status')) {
            state.sellerOrderStatus = params[0];
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO commerce_order_status_history')) {
            state.histories.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('UPDATE commerce_orders SET payment_status')) {
            state.paymentStatus = 'expired';
            state.expired = true;
            return [{ affectedRows: 1 }];
          }
          throw new Error(`Unexpected transaction SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };

  assert.equal(await expirePendingCommerceOrders(pool), 1);
  assert.equal(state.stock, 5);
  assert.equal(state.orderStatus, 'cancelled');
  assert.equal(state.sellerOrderStatus, 'cancelled');
  assert.equal(state.paymentStatus, 'expired');
  assert.match(state.histories[0][6], /reservation expired automatically/i);
  assert.equal(await expirePendingCommerceOrders(pool), 0);
});
