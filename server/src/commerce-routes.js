import { createHash, randomUUID } from 'node:crypto';
import { parseJson, withTransaction } from './listing-engine.js';
import { enqueueUserNotification } from './communication-service.js';

const EMPTY_VARIANT_KEY = '00000000-0000-0000-0000-000000000000';
const PHONE_PATTERN = /^\+?[0-9\s().-]{7,32}$/;
const MAX_ITEM_QUANTITY = 99;
const RESERVATION_TTL_MINUTES = 30;

class CommerceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function fail(status, code, message) {
  throw new CommerceError(status, code, message);
}

function sendError(res, status, code, message) {
  return res.status(status).json({ code, message });
}

function handleError(res, error, next) {
  if (error instanceof CommerceError) {
    return sendError(res, error.status, error.code, error.message);
  }
  if (error.code === 'ER_DUP_ENTRY') {
    return sendError(res, 409, 'duplicate_request', 'This request conflicts with an existing commerce record.');
  }
  return next(error);
}

function cleanText(value, field, max, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    return required ? fail(400, 'invalid_input', `${field} is required.`) : null;
  }
  if (typeof value !== 'string') fail(400, 'invalid_input', `${field} must be text.`);
  const result = value.trim();
  if (required && !result) fail(400, 'invalid_input', `${field} is required.`);
  if (result.length > max) fail(400, 'invalid_input', `${field} must be no more than ${max} characters.`);
  return result || null;
}

function quantityValue(value) {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
    fail(400, 'invalid_quantity', `Quantity must be between 1 and ${MAX_ITEM_QUANTITY}.`);
  }
  return quantity;
}

function cents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) fail(409, 'invalid_price', 'Product price is unavailable.');
  return Math.round(amount * 100);
}

function amount(centsValue) {
  return Number((centsValue / 100).toFixed(2));
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function pagination(query) {
  const pageInput = Number.parseInt(query.page, 10);
  const limitInput = Number.parseInt(query.limit, 10);
  const page = Number.isSafeInteger(pageInput) && pageInput > 0 ? Math.min(pageInput, 100000) : 1;
  const limit = Number.isSafeInteger(limitInput) ? Math.min(Math.max(limitInput, 1), 50) : 20;
  return { page, limit, offset: (page - 1) * limit };
}

function stockStatus(quantity) {
  if (quantity <= 0) return 'out_of_stock';
  return quantity <= 5 ? 'low_stock' : 'in_stock';
}

function mapAddress(row) {
  return {
    id: row.id,
    label: row.label,
    fullName: row.full_name,
    phone: row.phone,
    addressLine1: row.address_line_1,
    addressLine2: row.address_line_2 || null,
    city: row.city,
    state: row.state || null,
    postalCode: row.postal_code,
    country: row.country,
    isDefault: Boolean(row.is_default),
  };
}

function parseAddress(body = {}) {
  const address = {
    label: cleanText(body.label, 'Address label', 60, { required: true }),
    fullName: cleanText(body.fullName, 'Recipient name', 160, { required: true }),
    phone: cleanText(body.phone, 'Phone number', 32, { required: true }),
    addressLine1: cleanText(body.addressLine1, 'Address line 1', 240, { required: true }),
    addressLine2: cleanText(body.addressLine2, 'Address line 2', 240),
    city: cleanText(body.city, 'City', 120, { required: true }),
    state: cleanText(body.state, 'State or region', 120),
    postalCode: cleanText(body.postalCode, 'Postal code', 24, { required: true }),
    country: cleanText(body.country, 'Country', 80, { required: true }),
    isDefault: body.isDefault === true,
  };
  if (!PHONE_PATTERN.test(address.phone)) fail(400, 'invalid_phone', 'Enter a valid contact phone number.');
  return address;
}

function addressSnapshot(row) {
  return {
    fullName: row.full_name,
    phone: row.phone,
    addressLine1: row.address_line_1,
    addressLine2: row.address_line_2 || null,
    city: row.city,
    state: row.state || null,
    postalCode: row.postal_code,
    country: row.country,
  };
}

function mapOrderSummary(row) {
  return {
    id: row.id,
    status: row.status,
    paymentStatus: row.payment_status,
    fulfillmentMethod: row.fulfillment_method,
    currency: row.currency,
    itemsSubtotal: Number(row.items_subtotal_amount),
    shippingEstimate: row.shipping_estimate_amount === null ? null : Number(row.shipping_estimate_amount),
    taxAmount: row.tax_amount === null ? null : Number(row.tax_amount),
    totalAmount: row.total_amount === null ? null : Number(row.total_amount),
    reservationExpiresAt: row.reservation_expires_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertCustomer(pool, userId) {
  const [rows] = await pool.query(
    'SELECT role FROM user_roles WHERE user_id = ? AND role = ? LIMIT 1',
    [userId, 'customer']
  );
  if (!rows.length) fail(403, 'customer_role_required', 'A customer account is required to use shopping cart and orders.');
}

async function assertBusiness(pool, userId) {
  const [rows] = await pool.query(
    'SELECT role FROM user_roles WHERE user_id = ? AND role = ? LIMIT 1',
    [userId, 'business']
  );
  if (!rows.length) fail(403, 'business_role_required', 'A business account is required to manage shop orders.');
}

async function openCart(connection, userId, create = false) {
  if (create) {
    await connection.query(
      'INSERT IGNORE INTO commerce_carts (id, customer_user_id) VALUES (?, ?)',
      [randomUUID(), userId]
    );
  }
  const [rows] = await connection.query(
    `SELECT id, customer_user_id, seller_user_id
       FROM commerce_carts WHERE customer_user_id = ? LIMIT 1${create ? ' FOR UPDATE' : ''}`,
    [userId]
  );
  return rows[0] || null;
}

async function loadPurchasableProduct(connection, productId, customerId, lock = false) {
  const [rows] = await connection.query(
    `SELECT p.*, ml.status AS listing_status, ml.is_public AS listing_is_public,
            ml.visibility AS listing_visibility, bp.shop_settings,
            bml.status AS business_listing_status,
            bml.is_public AS business_listing_is_public,
            bml.visibility AS business_listing_visibility
       FROM products p
       LEFT JOIN marketplace_listings ml
         ON ml.id = p.id AND ml.listing_type = 'product'
       LEFT JOIN business_profiles bp ON bp.user_id = p.seller_user_id
       LEFT JOIN marketplace_listings bml
         ON bml.id = bp.listing_id AND bml.listing_type = 'business_profile'
      WHERE p.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [productId]
  );
  const product = rows[0];
  if (!product ||
      product.status !== 'published' ||
      !Boolean(product.is_active) ||
      product.listing_status !== 'published' ||
      !Boolean(product.listing_is_public) ||
      product.listing_visibility !== 'public' ||
      (product.seller_user_id === customerId)) {
    fail(409, 'product_unavailable', 'This product is no longer available for purchase.');
  }
  const settings = parseJson(product.shop_settings, {}) || {};
  if (settings.publicVisibility === false ||
      (product.business_listing_status &&
        (product.business_listing_status !== 'published' ||
          !Boolean(product.business_listing_is_public) ||
          product.business_listing_visibility !== 'public'))) {
    fail(409, 'product_unavailable', 'This shop is no longer accepting purchases.');
  }
  return {
    ...product,
    deliveryOptions: parseJson(product.delivery_options, {}) || {},
    shopSettings: settings,
  };
}

async function resolveStockSelection(connection, product, variantId, lock = false) {
  if (variantId) {
    const [variants] = await connection.query(
      `SELECT id, product_id, sku, attributes, price, stock_quantity, is_active
         FROM product_variants
        WHERE id = ? AND product_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [variantId, product.id]
    );
    const variant = variants[0];
    if (!variant || !Boolean(variant.is_active)) {
      fail(409, 'variant_unavailable', 'Choose an active product variant.');
    }
    return {
      variant,
      stock: Number(variant.stock_quantity || 0),
      unitPrice: variant.price === null ? Number(product.price) : Number(variant.price),
      sku: variant.sku || product.sku || null,
    };
  }
  const [activeVariants] = await connection.query(
    'SELECT COUNT(*) AS count FROM product_variants WHERE product_id = ? AND is_active = TRUE',
    [product.id]
  );
  if (Number(activeVariants[0]?.count || 0) > 0) {
    fail(400, 'variant_required', 'Select a product variant before adding it to your cart.');
  }
  return {
    variant: null,
    stock: Number(product.stock_quantity || 0),
    unitPrice: Number(product.price),
    sku: product.sku || null,
  };
}

async function loadCartRows(queryable, cartId, { lock = false } = {}) {
  const [rows] = await queryable.query(
    `SELECT ci.id, ci.product_id, ci.variant_id, ci.variant_key, ci.quantity,
            p.name, p.seller_user_id, p.status AS product_status,
            p.is_active AS product_active, p.price AS product_price, p.currency,
            p.stock_quantity AS product_stock, p.sku AS product_sku,
            p.delivery_options, bp.shop_settings,
            bml.status AS business_listing_status,
            bml.is_public AS business_listing_is_public,
            bml.visibility AS business_listing_visibility,
            pv.id AS active_variant_id, pv.sku AS variant_sku,
            pv.attributes AS variant_attributes, pv.price AS variant_price,
            pv.stock_quantity AS variant_stock, pv.is_active AS variant_active,
            ml.status AS listing_status, ml.is_public AS listing_is_public,
            ml.visibility AS listing_visibility,
            (SELECT COUNT(*) FROM product_variants pva
              WHERE pva.product_id = p.id AND pva.is_active = TRUE) AS active_variant_count
       FROM commerce_cart_items ci
       LEFT JOIN products p ON p.id = ci.product_id
       LEFT JOIN product_variants pv
         ON pv.id = ci.variant_id AND pv.product_id = ci.product_id
       LEFT JOIN marketplace_listings ml
         ON ml.id = p.id AND ml.listing_type = 'product'
       LEFT JOIN business_profiles bp ON bp.user_id = p.seller_user_id
       LEFT JOIN marketplace_listings bml
         ON bml.id = bp.listing_id AND bml.listing_type = 'business_profile'
      WHERE ci.cart_id = ?
      ORDER BY ci.created_at ASC${lock ? ' FOR UPDATE' : ''}`,
    [cartId]
  );
  return rows.map((row) => {
    const variantSelected = Boolean(row.variant_id);
    const variantValid = !variantSelected ||
      (row.active_variant_id === row.variant_id && Boolean(row.variant_active));
    const unitPrice = variantSelected
      ? (row.variant_price === null ? Number(row.product_price || 0) : Number(row.variant_price || 0))
      : Number(row.product_price || 0);
    const stockQuantity = variantSelected ? Number(row.variant_stock || 0) : Number(row.product_stock || 0);
    const isAvailable = Boolean(
      row.product_status === 'published' &&
      row.product_active &&
      row.listing_status === 'published' &&
      row.listing_is_public &&
      row.listing_visibility === 'public' &&
      (!row.business_listing_status ||
        (row.business_listing_status === 'published' &&
          row.business_listing_is_public &&
          row.business_listing_visibility === 'public')) &&
      parseJson(row.shop_settings, {})?.publicVisibility !== false &&
      variantValid &&
      (variantSelected || Number(row.active_variant_count || 0) === 0) &&
      stockQuantity >= Number(row.quantity)
    );
    const variantAttributes = parseJson(row.variant_attributes, {}) || {};
    return {
      id: row.id,
      productId: row.product_id,
      variantId: row.variant_id || null,
      name: row.name || 'Unavailable product',
      sku: (variantSelected ? row.variant_sku : row.product_sku) || null,
      variantAttributes: variantSelected ? variantAttributes : null,
      quantity: Number(row.quantity),
      unitPrice,
      lineSubtotal: amount(cents(unitPrice) * Number(row.quantity)),
      currency: row.currency || 'INR',
      stockQuantity,
      isAvailable,
      deliveryOptions: parseJson(row.delivery_options, {}) || {},
      shopSettings: parseJson(row.shop_settings, {}) || {},
    };
  });
}

async function loadCartPayload(queryable, userId) {
  const [carts] = await queryable.query(
    'SELECT id, seller_user_id FROM commerce_carts WHERE customer_user_id = ? LIMIT 1',
    [userId]
  );
  if (!carts.length) {
    return {
      cartId: null,
      sellerUserId: null,
      items: [],
      itemCount: 0,
      itemsSubtotal: 0,
      currency: 'INR',
      hasUnavailableItems: false,
      seller: null,
      pickupLocations: [],
    };
  }
  const cart = carts[0];
  const items = await loadCartRows(queryable, cart.id);
  const currency = items[0]?.currency || 'INR';
  const subtotalCents = items.reduce((sum, item) => sum + cents(item.unitPrice) * item.quantity, 0);
  let seller = null;
  let pickupLocations = [];
  if (cart.seller_user_id) {
    const [sellerRows] = await queryable.query(
      `SELECT u.name, bp.profile, bp.shop_settings
         FROM users u LEFT JOIN business_profiles bp ON bp.user_id = u.id
        WHERE u.id = ? LIMIT 1`,
      [cart.seller_user_id]
    );
    const sellerRow = sellerRows[0];
    const profile = parseJson(sellerRow?.profile, {}) || {};
    const settings = parseJson(sellerRow?.shop_settings, {}) || {};
    seller = {
      displayName: settings.storeDisplayName || profile.companyName || profile.businessName || sellerRow?.name || 'Shop',
      deliveryEnabled: settings.deliveryEnabled !== false,
      pickupEnabled: settings.pickupEnabled !== false,
    };
    const [locations] = await queryable.query(
      `SELECT id, label, address, city, state, pickup_enabled
         FROM business_shop_locations
        WHERE business_user_id = ? AND is_active = TRUE AND pickup_enabled = TRUE
        ORDER BY is_primary DESC, created_at ASC`,
      [cart.seller_user_id]
    );
    pickupLocations = locations.map((location) => ({
      id: location.id,
      label: location.label,
      address: location.address,
      city: location.city,
      state: location.state || null,
    }));
    seller.pickupEnabled = seller.pickupEnabled && pickupLocations.length > 0;
  }
  return {
    cartId: cart.id,
    sellerUserId: cart.seller_user_id || null,
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    itemsSubtotal: amount(subtotalCents),
    currency,
    hasUnavailableItems: items.some((item) => !item.isAvailable),
    seller,
    pickupLocations,
  };
}

async function getOrderDetail(queryable, orderId) {
  const [orders] = await queryable.query(
    `SELECT o.*, so.id AS seller_order_id, so.status AS seller_order_status,
            u.name AS seller_owner_name, bp.profile AS seller_profile,
            bp.shop_settings AS seller_shop_settings
       FROM commerce_orders o
       LEFT JOIN commerce_seller_orders so ON so.order_id = o.id
       JOIN users u ON u.id = o.seller_user_id
       LEFT JOIN business_profiles bp ON bp.user_id = o.seller_user_id
      WHERE o.id = ? LIMIT 1`,
    [orderId]
  );
  if (!orders.length) return null;
  const order = orders[0];
  const [items] = await queryable.query(
    `SELECT product_name, product_sku, variant_snapshot, quantity, unit_price,
            line_total, currency, return_policy_snapshot
       FROM commerce_order_items
      WHERE order_id = ? ORDER BY created_at ASC`,
    [orderId]
  );
  const [history] = await queryable.query(
    `SELECT from_status, to_status, reason, created_at
       FROM commerce_order_status_history
      WHERE order_id = ? ORDER BY created_at ASC`,
    [orderId]
  );
  return {
    ...mapOrderSummary(order),
    sellerOrderStatus: order.seller_order_status,
    contactName: order.contact_name,
    contactPhone: order.contact_phone,
    address: parseJson(order.address_snapshot, null),
    pickupLocation: parseJson(order.pickup_snapshot, null),
    customerNotes: order.customer_notes || null,
    sellerName: (() => {
      const profile = parseJson(order.seller_profile, {}) || {};
      const settings = parseJson(order.seller_shop_settings, {}) || {};
      return settings.storeDisplayName || profile.companyName || profile.businessName || order.seller_owner_name;
    })(),
    items: items.map((item) => ({
      name: item.product_name,
      sku: item.product_sku || null,
      variant: parseJson(item.variant_snapshot, null),
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      lineTotal: Number(item.line_total),
      currency: item.currency,
      returnEligible: Boolean(item.return_policy_snapshot),
    })),
    history: history.map((entry) => ({
      fromStatus: entry.from_status || null,
      toStatus: entry.to_status,
      reason: entry.reason || null,
      createdAt: entry.created_at,
    })),
  };
}

async function getAuthorizedOrder(queryable, orderId, userId, audience) {
  const [rows] = await queryable.query(
    `SELECT o.id, o.customer_user_id, o.seller_user_id
       FROM commerce_orders o WHERE o.id = ? LIMIT 1`,
    [orderId]
  );
  const order = rows[0];
  const allowed = order && (audience === 'customer'
    ? order.customer_user_id === userId
    : order.seller_user_id === userId);
  return allowed ? order : null;
}

async function recordStatus(connection, order, sellerOrderId, nextStatus, actorId, reason = null) {
  await connection.query(
    `UPDATE commerce_orders SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = ?`,
    [nextStatus, order.id, order.status]
  );
  if (sellerOrderId) {
    await connection.query(
      `UPDATE commerce_seller_orders SET status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [nextStatus, sellerOrderId]
    );
  }
  const historyId = randomUUID();
  await connection.query(
    `INSERT INTO commerce_order_status_history
       (id, order_id, seller_order_id, from_status, to_status, actor_user_id, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [historyId, order.id, sellerOrderId, order.status, nextStatus, actorId, reason]
  );
  const recipients = actorId
    ? [actorId === order.customer_user_id ? order.seller_user_id : order.customer_user_id]
    : [order.customer_user_id, order.seller_user_id];
  for (const userId of recipients) {
    await enqueueUserNotification(connection, {
      userId,
      category: 'orders',
      eventType: nextStatus === 'return_requested' ? 'order.return_requested' : 'order.status_changed',
      title: 'Order update',
      body: `Your order status is now ${nextStatus.replaceAll('_', ' ')}.`,
      targetType: 'order',
      targetId: order.id,
      targetUrl: `/order/${encodeURIComponent(order.id)}`,
      dedupeKey: `order-status:${historyId}:${userId}`,
    });
  }
}

async function updateStock(connection, item, delta, reason, actorId, orderId = null, orderItemId = null) {
  if (item.variant_id) {
    const [variantResult] = await connection.query(
      `UPDATE product_variants
          SET stock_quantity = stock_quantity + ?, version = version + 1,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND product_id = ? AND stock_quantity + ? >= 0`,
      [delta, item.variant_id, item.product_id, delta]
    );
    if (!variantResult.affectedRows) fail(409, 'stock_changed', 'Inventory changed during checkout. Refresh the cart.');
    const [sumRows] = await connection.query(
      `SELECT COALESCE(SUM(stock_quantity), 0) AS total
         FROM product_variants WHERE product_id = ? AND is_active = TRUE`,
      [item.product_id]
    );
    const total = Number(sumRows[0]?.total || 0);
    await connection.query(
      `UPDATE products SET stock_quantity = ?, stock_status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [total, stockStatus(total), item.product_id]
    );
  } else {
    const [productResult] = await connection.query(
      `UPDATE products
          SET stock_quantity = stock_quantity + ?, stock_status = stock_status,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND stock_quantity + ? >= 0`,
      [delta, item.product_id, delta]
    );
    if (!productResult.affectedRows) fail(409, 'stock_changed', 'Inventory changed during checkout. Refresh the cart.');
    const [stockRows] = await connection.query(
      'SELECT stock_quantity FROM products WHERE id = ? LIMIT 1',
      [item.product_id]
    );
    const currentStock = Number(stockRows[0]?.stock_quantity || 0);
    await connection.query(
      'UPDATE products SET stock_status = ? WHERE id = ?',
      [stockStatus(currentStock), item.product_id]
    );
  }
  await connection.query(
    `INSERT INTO commerce_inventory_movements
       (id, product_id, variant_id, order_id, order_item_id, changed_by_user_id, quantity_delta, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), item.product_id, item.variant_id || null, orderId, orderItemId, actorId, delta, reason]
  );
}

async function cartFingerprint(connection, cartId) {
  const [rows] = await connection.query(
    `SELECT product_id, variant_key, quantity FROM commerce_cart_items
      WHERE cart_id = ? ORDER BY product_id, variant_key FOR UPDATE`,
    [cartId]
  );
  return { rows, fingerprint: hash(rows.map((row) => ({
    productId: row.product_id,
    variantKey: row.variant_key,
    quantity: Number(row.quantity),
  }))) };
}

export async function expirePendingCommerceOrders(pool) {
  const [expired] = await pool.query(
    `SELECT id FROM commerce_orders
      WHERE status = 'pending_payment'
        AND payment_status IN ('pending', 'failed')
        AND reservation_expires_at IS NOT NULL
        AND reservation_expires_at <= UTC_TIMESTAMP()
      ORDER BY reservation_expires_at ASC LIMIT 50`
  );
  let expiredCount = 0;
  for (const candidate of expired) {
    const changed = await withTransaction(pool, async (connection) => {
      const [orders] = await connection.query(
        `SELECT * FROM commerce_orders
          WHERE id = ? AND status = 'pending_payment'
            AND payment_status IN ('pending', 'failed')
            AND reservation_expires_at <= UTC_TIMESTAMP()
          LIMIT 1 FOR UPDATE`,
        [candidate.id]
      );
      if (!orders.length) return false;
      const order = orders[0];
      const [sellerOrders] = await connection.query(
        'SELECT id FROM commerce_seller_orders WHERE order_id = ? LIMIT 1 FOR UPDATE',
        [order.id]
      );
      const [items] = await connection.query(
        'SELECT product_id, variant_id, quantity FROM commerce_order_items WHERE order_id = ? FOR UPDATE',
        [order.id]
      );
      for (const item of items) {
        await updateStock(
          connection,
          item,
          Number(item.quantity),
          'reservation_expired',
          null,
          order.id,
          null
        );
      }
      await recordStatus(
        connection,
        order,
        sellerOrders[0]?.id || null,
        'cancelled',
        null,
        'Unpaid order reservation expired automatically'
      );
      await connection.query(
        `UPDATE commerce_orders
            SET payment_status = 'expired', reservation_expires_at = NULL
          WHERE id = ?`,
        [order.id]
      );
      return true;
    });
    if (changed) expiredCount += 1;
  }
  return expiredCount;
}

export function registerCommerceRoutes(router, { pool, authenticate, paymentProvider = null }) {
  router.get('/marketplace/addresses', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const [rows] = await pool.query(
        `SELECT * FROM commerce_addresses
          WHERE customer_user_id = ? ORDER BY is_default DESC, created_at DESC`,
        [req.auth.userId]
      );
      return res.json({ addresses: rows.map(mapAddress) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.post('/marketplace/addresses', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const input = parseAddress(req.body);
      const addressId = randomUUID();
      const result = await withTransaction(pool, async (connection) => {
        const [countRows] = await connection.query(
          'SELECT COUNT(*) AS count FROM commerce_addresses WHERE customer_user_id = ?',
          [req.auth.userId]
        );
        if (Number(countRows[0]?.count || 0) >= 12) {
          fail(409, 'address_limit', 'You can save up to 12 delivery addresses.');
        }
        const isDefault = input.isDefault || Number(countRows[0]?.count || 0) === 0;
        if (isDefault) {
          await connection.query(
            'UPDATE commerce_addresses SET is_default = FALSE WHERE customer_user_id = ?',
            [req.auth.userId]
          );
        }
        await connection.query(
          `INSERT INTO commerce_addresses
             (id, customer_user_id, label, full_name, phone, address_line_1,
              address_line_2, city, state, postal_code, country, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            addressId, req.auth.userId, input.label, input.fullName, input.phone,
            input.addressLine1, input.addressLine2, input.city, input.state,
            input.postalCode, input.country, isDefault,
          ]
        );
        return isDefault;
      });
      return res.status(201).json({
        address: { id: addressId, ...input, isDefault: result },
      });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.patch('/marketplace/addresses/:id', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const input = parseAddress(req.body);
      const [result] = await pool.query(
        `UPDATE commerce_addresses
            SET label = ?, full_name = ?, phone = ?, address_line_1 = ?,
                address_line_2 = ?, city = ?, state = ?, postal_code = ?, country = ?,
                updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND customer_user_id = ?`,
        [
          input.label, input.fullName, input.phone, input.addressLine1, input.addressLine2,
          input.city, input.state, input.postalCode, input.country, req.params.id, req.auth.userId,
        ]
      );
      if (!result.affectedRows) return sendError(res, 404, 'address_not_found', 'Delivery address was not found.');
      if (input.isDefault) {
        await withTransaction(pool, async (connection) => {
          await connection.query(
            'UPDATE commerce_addresses SET is_default = FALSE WHERE customer_user_id = ?',
            [req.auth.userId]
          );
          await connection.query(
            'UPDATE commerce_addresses SET is_default = TRUE WHERE id = ? AND customer_user_id = ?',
            [req.params.id, req.auth.userId]
          );
        });
      }
      const [rows] = await pool.query(
        'SELECT * FROM commerce_addresses WHERE id = ? AND customer_user_id = ? LIMIT 1',
        [req.params.id, req.auth.userId]
      );
      return res.json({ address: mapAddress(rows[0]) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.delete('/marketplace/addresses/:id', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const [result] = await pool.query(
        'DELETE FROM commerce_addresses WHERE id = ? AND customer_user_id = ?',
        [req.params.id, req.auth.userId]
      );
      if (!result.affectedRows) return sendError(res, 404, 'address_not_found', 'Delivery address was not found.');
      return res.json({ removed: true });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.get('/marketplace/cart', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      return res.json({ cart: await loadCartPayload(pool, req.auth.userId) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.post('/marketplace/cart/items', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const productId = cleanText(req.body?.productId, 'Product', 36, { required: true });
      const variantId = cleanText(req.body?.variantId, 'Variant', 36);
      const quantity = quantityValue(req.body?.quantity ?? 1);
      await withTransaction(pool, async (connection) => {
        const cart = await openCart(connection, req.auth.userId, true);
        const product = await loadPurchasableProduct(connection, productId, req.auth.userId, true);
        if (cart.seller_user_id && cart.seller_user_id !== product.seller_user_id) {
          fail(409, 'single_seller_cart', 'Your cart is limited to one shop. Remove or check out the current shop items first.');
        }
        const selection = await resolveStockSelection(connection, product, variantId, true);
        if (selection.stock < quantity) fail(409, 'insufficient_stock', 'The selected product option does not have enough stock.');
        const [currencyRows] = await connection.query(
          `SELECT p.currency FROM commerce_cart_items ci
             JOIN products p ON p.id = ci.product_id
            WHERE ci.cart_id = ? LIMIT 1`,
          [cart.id]
        );
        if (currencyRows.length && currencyRows[0].currency !== product.currency) {
          fail(409, 'currency_mismatch', 'A cart can contain products in only one currency.');
        }
        const variantKey = variantId || EMPTY_VARIANT_KEY;
        const [existingItems] = await connection.query(
          `SELECT id, quantity FROM commerce_cart_items
            WHERE cart_id = ? AND product_id = ? AND variant_key = ? LIMIT 1 FOR UPDATE`,
          [cart.id, productId, variantKey]
        );
        const nextQuantity = Number(existingItems[0]?.quantity || 0) + quantity;
        if (nextQuantity > selection.stock) {
          fail(409, 'insufficient_stock', 'The requested quantity exceeds the available stock.');
        }
        if (existingItems.length) {
          await connection.query(
            'UPDATE commerce_cart_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [nextQuantity, existingItems[0].id]
          );
        } else {
          await connection.query(
            `INSERT INTO commerce_cart_items
               (id, cart_id, product_id, variant_id, variant_key, quantity)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [randomUUID(), cart.id, productId, variantId, variantKey, quantity]
          );
        }
        await connection.query(
          'UPDATE commerce_carts SET seller_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [product.seller_user_id, cart.id]
        );
      });
      return res.status(200).json({ cart: await loadCartPayload(pool, req.auth.userId) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.patch('/marketplace/cart/items/:id', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const quantity = quantityValue(req.body?.quantity);
      await withTransaction(pool, async (connection) => {
        const cart = await openCart(connection, req.auth.userId, false);
        if (!cart) fail(404, 'cart_item_not_found', 'Cart item was not found.');
        await connection.query(
          `SELECT id FROM commerce_carts WHERE id = ? FOR UPDATE`,
          [cart.id]
        );
        const [items] = await connection.query(
          `SELECT product_id, variant_id FROM commerce_cart_items
            WHERE id = ? AND cart_id = ? LIMIT 1 FOR UPDATE`,
          [req.params.id, cart.id]
        );
        if (!items.length) fail(404, 'cart_item_not_found', 'Cart item was not found.');
        const product = await loadPurchasableProduct(connection, items[0].product_id, req.auth.userId, true);
        const selection = await resolveStockSelection(connection, product, items[0].variant_id, true);
        if (quantity > selection.stock) fail(409, 'insufficient_stock', 'The requested quantity exceeds the available stock.');
        await connection.query(
          `UPDATE commerce_cart_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND cart_id = ?`,
          [quantity, req.params.id, cart.id]
        );
      });
      return res.json({ cart: await loadCartPayload(pool, req.auth.userId) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.delete('/marketplace/cart/items/:id', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      await withTransaction(pool, async (connection) => {
        const cart = await openCart(connection, req.auth.userId, false);
        if (!cart) fail(404, 'cart_item_not_found', 'Cart item was not found.');
        await connection.query('SELECT id FROM commerce_carts WHERE id = ? FOR UPDATE', [cart.id]);
        const [result] = await connection.query(
          'DELETE FROM commerce_cart_items WHERE id = ? AND cart_id = ?',
          [req.params.id, cart.id]
        );
        if (!result.affectedRows) fail(404, 'cart_item_not_found', 'Cart item was not found.');
        const [remaining] = await connection.query(
          'SELECT COUNT(*) AS count FROM commerce_cart_items WHERE cart_id = ?',
          [cart.id]
        );
        if (!Number(remaining[0]?.count || 0)) {
          await connection.query(
            'UPDATE commerce_carts SET seller_user_id = NULL WHERE id = ?',
            [cart.id]
          );
        }
      });
      return res.json({ cart: await loadCartPayload(pool, req.auth.userId) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.post('/marketplace/orders', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const body = req.body || {};
      if (['couponCode', 'discount', 'tax', 'shipping', 'subtotal', 'total']
        .some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
        return sendError(res, 400, 'unsupported_price_override', 'Coupons and client-supplied prices are not supported.');
      }
      const idempotencyKey = req.get?.('idempotency-key') || body.idempotencyKey;
      if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8 || idempotencyKey.length > 100) {
        return sendError(res, 400, 'idempotency_key_required', 'Provide a unique checkout idempotency key.');
      }
      const fulfillmentMethod = body.fulfillmentMethod;
      if (!['delivery', 'pickup'].includes(fulfillmentMethod)) {
        return sendError(res, 400, 'invalid_fulfillment', 'Choose delivery or store pickup.');
      }
      const contactName = cleanText(body.contactName, 'Contact name', 160, { required: true });
      const contactPhone = cleanText(body.contactPhone, 'Contact phone', 32, { required: true });
      if (!PHONE_PATTERN.test(contactPhone)) fail(400, 'invalid_phone', 'Enter a valid contact phone number.');
      const customerNotes = cleanText(body.customerNotes, 'Order notes', 1000);
      const addressId = fulfillmentMethod === 'delivery'
        ? cleanText(body.addressId, 'Delivery address', 36, { required: true })
        : null;
      const pickupLocationId = fulfillmentMethod === 'pickup'
        ? cleanText(body.pickupLocationId, 'Pickup location', 36, { required: true })
        : null;
      const payloadHash = hash({
        fulfillmentMethod,
        addressId,
        pickupLocationId,
        contactName,
        contactPhone,
        customerNotes,
      });

      const result = await withTransaction(pool, async (connection) => {
        const [existingOrders] = await connection.query(
          `SELECT id, request_hash, cart_fingerprint
             FROM commerce_orders
            WHERE customer_user_id = ? AND idempotency_key = ? LIMIT 1`,
          [req.auth.userId, idempotencyKey.trim()]
        );
        const cart = await openCart(connection, req.auth.userId, false);
        if (existingOrders.length) {
          const existing = existingOrders[0];
          if (existing.request_hash !== payloadHash) {
            fail(409, 'idempotency_conflict', 'This checkout key was already used for a different request.');
          }
          if (cart) {
            const current = await cartFingerprint(connection, cart.id);
            if (current.rows.length && current.fingerprint !== existing.cart_fingerprint) {
              fail(409, 'idempotency_conflict', 'The cart changed after this checkout key was used.');
            }
          }
          return { orderId: existing.id, replay: true };
        }
        if (!cart) fail(409, 'empty_cart', 'Add products to your cart before checking out.');
        await connection.query('SELECT id FROM commerce_carts WHERE id = ? FOR UPDATE', [cart.id]);
        const [lockedExistingOrders] = await connection.query(
          `SELECT id, request_hash, cart_fingerprint
             FROM commerce_orders
            WHERE customer_user_id = ? AND idempotency_key = ? LIMIT 1 FOR UPDATE`,
          [req.auth.userId, idempotencyKey.trim()]
        );
        if (lockedExistingOrders.length) {
          const existing = lockedExistingOrders[0];
          if (existing.request_hash !== payloadHash) {
            fail(409, 'idempotency_conflict', 'This checkout key was already used for a different request.');
          }
          const current = await cartFingerprint(connection, cart.id);
          if (current.rows.length && current.fingerprint !== existing.cart_fingerprint) {
            fail(409, 'idempotency_conflict', 'The cart changed after this checkout key was used.');
          }
          return { orderId: existing.id, replay: true };
        }
        const fingerprint = await cartFingerprint(connection, cart.id);
        if (!fingerprint.rows.length) fail(409, 'empty_cart', 'Add products to your cart before checking out.');
        const cartItems = await loadCartRows(connection, cart.id, { lock: true });
        if (cartItems.some((item) => !item.isAvailable)) {
          fail(409, 'cart_item_unavailable', 'Remove unavailable or out-of-stock products before checking out.');
        }

        let address = null;
        if (addressId) {
          const [addressRows] = await connection.query(
            `SELECT * FROM commerce_addresses
              WHERE id = ? AND customer_user_id = ? LIMIT 1`,
            [addressId, req.auth.userId]
          );
          if (!addressRows.length) fail(404, 'address_not_found', 'Select one of your saved delivery addresses.');
          address = addressRows[0];
        }

        let pickup = null;
        if (pickupLocationId) {
          const [locationRows] = await connection.query(
            `SELECT l.*, bp.shop_settings
               FROM business_shop_locations l
               LEFT JOIN business_profiles bp ON bp.user_id = l.business_user_id
              WHERE l.id = ? AND l.business_user_id = ? AND l.is_active = TRUE
                AND l.pickup_enabled = TRUE LIMIT 1`,
            [pickupLocationId, cart.seller_user_id]
          );
          if (!locationRows.length) fail(400, 'pickup_unavailable', 'Choose an active pickup location for this shop.');
          const settings = parseJson(locationRows[0].shop_settings, {}) || {};
          if (settings.pickupEnabled === false) fail(400, 'pickup_unavailable', 'This shop does not offer pickup.');
          pickup = locationRows[0];
        }

        const lockedItems = [];
        let itemsSubtotalCents = 0;
        let shippingEstimateCents = 0;
        let hasShippingEstimate = true;
        let currency = null;
        for (const cartItem of fingerprint.rows) {
          const product = await loadPurchasableProduct(connection, cartItem.product_id, req.auth.userId, true);
          if (product.seller_user_id !== cart.seller_user_id) {
            fail(409, 'single_seller_cart', 'Your cart contains products from more than one shop. Check out one shop at a time.');
          }
          const selection = await resolveStockSelection(connection, product, cartItem.variant_key === EMPTY_VARIANT_KEY ? null : cartItem.variant_key, true);
          const quantity = Number(cartItem.quantity);
          if (selection.stock < quantity) fail(409, 'insufficient_stock', `${product.name} no longer has enough stock.`);
          if (currency && currency !== product.currency) fail(409, 'currency_mismatch', 'A cart can contain products in only one currency.');
          currency = product.currency;
          const unitPriceCents = cents(selection.unitPrice);
          const lineTotalCents = unitPriceCents * quantity;
          itemsSubtotalCents += lineTotalCents;
          const productDelivery = product.deliveryOptions.deliveryEnabled !== false;
          const productPickup = Boolean(product.deliveryOptions.pickupEnabled);
          if (fulfillmentMethod === 'delivery') {
            if (!productDelivery || product.shopSettings.deliveryEnabled === false) {
              fail(409, 'delivery_unavailable', `${product.name} is not available for delivery.`);
            }
            const fee = product.deliveryOptions.shippingFee;
            if (fee === null || fee === undefined || fee === '') {
              hasShippingEstimate = false;
            } else if (hasShippingEstimate !== false) {
              shippingEstimateCents += cents(fee) * quantity;
            }
          } else if (!productPickup || product.shopSettings.pickupEnabled === false) {
            fail(409, 'pickup_unavailable', `${product.name} is not available for pickup.`);
          }
          lockedItems.push({
            cartItem,
            product,
            selection,
            quantity,
            unitPriceCents,
            lineTotalCents,
            variantSnapshot: selection.variant
              ? {
                  id: selection.variant.id,
                  sku: selection.variant.sku || null,
                  attributes: parseJson(selection.variant.attributes, {}) || {},
                }
              : null,
          });
        }
        if (!currency) fail(409, 'empty_cart', 'Add products to your cart before checking out.');

        const orderId = randomUUID();
        const sellerOrderId = randomUUID();
        const pickupSnapshot = pickup ? {
          label: pickup.label,
          address: pickup.address,
          city: pickup.city,
          state: pickup.state || null,
        } : null;
        const returnPolicy = lockedItems[0].product.shopSettings.returnPolicyDefault || null;
        await connection.query(
          `INSERT INTO commerce_orders (
             id, customer_user_id, seller_user_id, address_id, address_snapshot,
             pickup_location_id, pickup_snapshot, contact_name, contact_phone,
             fulfillment_method, customer_notes, currency, items_subtotal_amount,
             shipping_estimate_amount, tax_amount, total_amount, status, payment_status,
             reservation_expires_at,
             idempotency_key, request_hash, cart_fingerprint
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL,
                     'pending_payment', 'pending',
                     DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${RESERVATION_TTL_MINUTES} MINUTE), ?, ?, ?)`,
          [
            orderId, req.auth.userId, cart.seller_user_id, address?.id || null,
            address ? JSON.stringify(addressSnapshot(address)) : null,
            pickup?.id || null, pickup ? JSON.stringify(pickupSnapshot) : null,
            contactName, contactPhone, fulfillmentMethod, customerNotes, currency,
            amount(itemsSubtotalCents),
            hasShippingEstimate ? amount(shippingEstimateCents) : null,
            idempotencyKey.trim(), payloadHash, fingerprint.fingerprint,
          ]
        );
        await connection.query(
          `INSERT INTO commerce_seller_orders (id, order_id, seller_user_id, status, fulfillment_method)
           VALUES (?, ?, ?, 'pending_payment', ?)`,
          [sellerOrderId, orderId, cart.seller_user_id, fulfillmentMethod]
        );

        for (const item of lockedItems) {
          const orderItemId = randomUUID();
          const itemReturnPolicy = item.product.return_policy || returnPolicy;
          await connection.query(
            `INSERT INTO commerce_order_items (
               id, order_id, seller_order_id, product_id, variant_id,
               product_name, product_sku, variant_snapshot, return_policy_snapshot,
               unit_price, quantity, line_total, currency
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              orderItemId, orderId, sellerOrderId, item.product.id,
              item.selection.variant?.id || null, item.product.name, item.selection.sku,
              item.variantSnapshot ? JSON.stringify(item.variantSnapshot) : null,
              itemReturnPolicy, amount(item.unitPriceCents), item.quantity,
              amount(item.lineTotalCents), currency,
            ]
          );
          await updateStock(
            connection,
            {
              product_id: item.product.id,
              variant_id: item.selection.variant?.id || null,
            },
            -item.quantity,
            'order_reservation',
            req.auth.userId,
            orderId,
            orderItemId
          );
        }

        await connection.query(
          `INSERT INTO commerce_order_status_history
             (id, order_id, seller_order_id, from_status, to_status, actor_user_id, reason)
           VALUES (?, ?, ?, NULL, 'pending_payment', ?, 'Order created; stock reserved pending payment')`,
          [randomUUID(), orderId, sellerOrderId, req.auth.userId]
        );
        await enqueueUserNotification(connection, {
          userId: cart.seller_user_id,
          category: 'orders',
          eventType: 'order.created',
          title: 'New order awaiting payment',
          body: 'A customer placed an order. Payment is not yet confirmed.',
          targetType: 'order',
          targetId: orderId,
          targetUrl: `/order/${encodeURIComponent(orderId)}`,
          dedupeKey: `order-created:${orderId}`,
        });
        await connection.query('DELETE FROM commerce_cart_items WHERE cart_id = ?', [cart.id]);
        await connection.query(
          'UPDATE commerce_carts SET seller_user_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [cart.id]
        );
        return { orderId, replay: false };
      });
      const order = await getOrderDetail(pool, result.orderId);
      return res.status(result.replay ? 200 : 201).json({
        order,
        idempotentReplay: result.replay,
        paymentReady: Boolean(
          paymentProvider &&
          typeof paymentProvider.createPayment === 'function' &&
          order.totalAmount !== null
        ),
      });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.get('/marketplace/orders', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const { page, limit, offset } = pagination(req.query || {});
      const [rows] = await pool.query(
        `SELECT * FROM commerce_orders
          WHERE customer_user_id = ?
          ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        [req.auth.userId, limit, offset]
      );
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM commerce_orders WHERE customer_user_id = ?',
        [req.auth.userId]
      );
      return res.json({
        orders: rows.map(mapOrderSummary),
        pagination: {
          page,
          limit,
          total: Number(countRows[0]?.total || 0),
          hasMore: offset + rows.length < Number(countRows[0]?.total || 0),
        },
      });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.get('/marketplace/orders/:id', authenticate, async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT customer_user_id, seller_user_id FROM commerce_orders WHERE id = ? LIMIT 1`,
        [req.params.id]
      );
      const order = rows[0];
      if (!order || (order.customer_user_id !== req.auth.userId && order.seller_user_id !== req.auth.userId)) {
        return sendError(res, 404, 'order_not_found', 'Order was not found.');
      }
      if (order.seller_user_id === req.auth.userId) await assertBusiness(pool, req.auth.userId);
      return res.json({ order: await getOrderDetail(pool, req.params.id) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.patch('/marketplace/orders/:id', authenticate, async (req, res, next) => {
    try {
      await assertCustomer(pool, req.auth.userId);
      const action = req.body?.action;
      if (!['cancel', 'request_return'].includes(action)) {
        return sendError(res, 400, 'invalid_order_action', 'Choose a supported order action.');
      }
      const reason = cleanText(req.body?.reason, 'Reason', 500);
      await withTransaction(pool, async (connection) => {
        const [orderRows] = await connection.query(
          `SELECT * FROM commerce_orders
            WHERE id = ? AND customer_user_id = ? LIMIT 1 FOR UPDATE`,
          [req.params.id, req.auth.userId]
        );
        if (!orderRows.length) fail(404, 'order_not_found', 'Order was not found.');
        const order = orderRows[0];
        const [sellerRows] = await connection.query(
          'SELECT id, status FROM commerce_seller_orders WHERE order_id = ? LIMIT 1 FOR UPDATE',
          [order.id]
        );
        const sellerOrder = sellerRows[0];
        if (action === 'cancel') {
          if (order.status !== 'pending_payment' || order.payment_status === 'paid') {
            fail(409, 'order_not_cancellable', 'Only unpaid orders awaiting payment can be cancelled here.');
          }
          const [items] = await connection.query(
            'SELECT product_id, variant_id, quantity FROM commerce_order_items WHERE order_id = ? FOR UPDATE',
            [order.id]
          );
          for (const item of items) {
            await updateStock(connection, item, Number(item.quantity), 'order_cancelled', req.auth.userId, order.id, null);
          }
          await recordStatus(connection, order, sellerOrder?.id || null, 'cancelled', req.auth.userId, reason);
          await connection.query(
            `UPDATE commerce_orders SET payment_status = 'cancelled' WHERE id = ?`,
            [order.id]
          );
          return;
        }
        if (order.status !== 'delivered') {
          fail(409, 'return_unavailable', 'Return requests are available only after delivery.');
        }
        const [items] = await connection.query(
          `SELECT COUNT(*) AS count FROM commerce_order_items
            WHERE order_id = ? AND (return_policy_snapshot IS NULL OR TRIM(return_policy_snapshot) = '')`,
          [order.id]
        );
        if (Number(items[0]?.count || 0) > 0) {
          fail(409, 'return_policy_unavailable', 'This order does not have a return policy recorded for every item.');
        }
        await recordStatus(connection, order, sellerOrder?.id || null, 'return_requested', req.auth.userId, reason);
      });
      return res.json({ order: await getOrderDetail(pool, req.params.id) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.get('/business/orders', authenticate, async (req, res, next) => {
    try {
      await assertBusiness(pool, req.auth.userId);
      const { page, limit, offset } = pagination(req.query || {});
      const [rows] = await pool.query(
        `SELECT o.*, so.status AS seller_order_status
           FROM commerce_orders o
           JOIN commerce_seller_orders so ON so.order_id = o.id
          WHERE so.seller_user_id = ?
          ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
        [req.auth.userId, limit, offset]
      );
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM commerce_seller_orders WHERE seller_user_id = ?',
        [req.auth.userId]
      );
      return res.json({
        orders: rows.map((row) => ({
          ...mapOrderSummary(row),
          sellerOrderStatus: row.seller_order_status,
          contactName: row.contact_name,
          contactPhone: row.contact_phone,
          address: parseJson(row.address_snapshot, null),
          pickupLocation: parseJson(row.pickup_snapshot, null),
        })),
        pagination: {
          page,
          limit,
          total: Number(countRows[0]?.total || 0),
          hasMore: offset + rows.length < Number(countRows[0]?.total || 0),
        },
      });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.patch('/business/orders/:id', authenticate, async (req, res, next) => {
    try {
      await assertBusiness(pool, req.auth.userId);
      const actions = {
        start_processing: 'processing',
        ready_for_pickup: 'ready_for_pickup',
        mark_shipped: 'shipped',
        mark_delivered: 'delivered',
        accept_return: 'returned',
        decline_return: 'delivered',
      };
      const nextStatus = actions[req.body?.action];
      if (!nextStatus) return sendError(res, 400, 'invalid_order_action', 'Choose a supported fulfilment action.');
      const reason = cleanText(req.body?.reason, 'Reason', 500);
      await withTransaction(pool, async (connection) => {
        const [rows] = await connection.query(
          `SELECT o.*, so.id AS seller_order_id, so.status AS seller_order_status
             FROM commerce_orders o
             JOIN commerce_seller_orders so ON so.order_id = o.id
            WHERE o.id = ? AND so.seller_user_id = ? LIMIT 1 FOR UPDATE`,
          [req.params.id, req.auth.userId]
        );
        if (!rows.length) fail(404, 'order_not_found', 'Order was not found.');
        const order = rows[0];
        const action = req.body.action;
        const valid = order.payment_status === 'paid' && (
          (action === 'start_processing' && order.status === 'confirmed') ||
          (action === 'ready_for_pickup' && order.status === 'processing' && order.fulfillment_method === 'pickup') ||
          (action === 'mark_shipped' && order.status === 'processing' && order.fulfillment_method === 'delivery') ||
          (action === 'mark_delivered' && ['ready_for_pickup', 'shipped'].includes(order.status)) ||
          (action === 'accept_return' && order.status === 'return_requested') ||
          (action === 'decline_return' && order.status === 'return_requested')
        );
        if (!valid) fail(409, 'invalid_order_transition', 'The order cannot move to this status yet.');
        if (action === 'accept_return' && req.body.restockReturnedItems === true) {
          const [items] = await connection.query(
            'SELECT product_id, variant_id, quantity FROM commerce_order_items WHERE order_id = ? FOR UPDATE',
            [order.id]
          );
          for (const item of items) {
            await updateStock(connection, item, Number(item.quantity), 'order_return_restock', req.auth.userId, order.id, null);
          }
        }
        await recordStatus(connection, order, order.seller_order_id, nextStatus, req.auth.userId, reason);
      });
      return res.json({ order: await getOrderDetail(pool, req.params.id) });
    } catch (error) {
      return handleError(res, error, next);
    }
  });

  router.post('/marketplace/payments/webhook', async (req, res, next) => {
    try {
      if (!paymentProvider || typeof paymentProvider.verifyWebhook !== 'function') {
        return sendError(res, 503, 'payment_provider_not_configured', 'No verified payment provider is configured.');
      }
      const event = await paymentProvider.verifyWebhook(req);
      if (!event?.verified ||
          !['payment.succeeded', 'payment.failed'].includes(event.type)) {
        return sendError(res, 401, 'invalid_payment_webhook', 'Payment event could not be verified.');
      }
      const provider = cleanText(event.provider, 'Payment provider', 40, { required: true });
      const eventId = cleanText(event.eventId, 'Payment event ID', 180, { required: true });
      const orderId = cleanText(event.orderId, 'Order ID', 36, { required: true });
      const paymentId = cleanText(event.paymentId, 'Provider payment ID', 160);
      const eventAmount = Number(event.amount);
      const currency = cleanText(event.currency, 'Payment currency', 8, { required: true }).toUpperCase();
      if (!Number.isFinite(eventAmount) || eventAmount < 0 || !/^[A-Z]{3,8}$/.test(currency)) {
        return sendError(res, 401, 'invalid_payment_webhook', 'Payment event could not be verified.');
      }
      await withTransaction(pool, async (connection) => {
        const [events] = await connection.query(
          `SELECT id FROM commerce_payment_events
            WHERE provider = ? AND provider_event_id = ? LIMIT 1`,
          [provider, eventId]
        );
        if (events.length) return;
        const [orders] = await connection.query(
          'SELECT * FROM commerce_orders WHERE id = ? LIMIT 1 FOR UPDATE',
          [orderId]
        );
        if (!orders.length) fail(404, 'order_not_found', 'Order was not found.');
        const order = orders[0];
        if (order.status !== 'pending_payment') {
          fail(409, 'invalid_payment_state', 'This order is not awaiting payment.');
        }
        if (event.type === 'payment.succeeded') {
          if (order.total_amount === null ||
              eventAmount !== Number(order.total_amount) ||
              currency !== String(order.currency).toUpperCase()) {
            fail(409, 'payment_amount_mismatch', 'Payment does not match a server-confirmed order total.');
          }
        }
        await connection.query(
          `INSERT INTO commerce_payment_events (id, provider, provider_event_id, order_id, event_type)
           VALUES (?, ?, ?, ?, ?)`,
          [randomUUID(), provider, eventId, order.id, event.type]
        );
        await connection.query(
          `INSERT INTO commerce_payments
             (id, order_id, provider, provider_payment_id, amount, currency, status)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), updated_at = CURRENT_TIMESTAMP`,
          [
            randomUUID(), order.id, provider, paymentId,
            eventAmount, currency,
            event.type === 'payment.succeeded' ? 'paid' : 'failed',
          ]
        );
        if (event.type === 'payment.succeeded') {
          const [sellerOrders] = await connection.query(
            'SELECT id FROM commerce_seller_orders WHERE order_id = ? LIMIT 1 FOR UPDATE',
            [order.id]
          );
          await connection.query(
            `UPDATE commerce_orders
                SET status = 'confirmed', payment_status = 'paid', updated_at = CURRENT_TIMESTAMP
              WHERE id = ? AND status = 'pending_payment'`,
            [order.id]
          );
          await connection.query(
            `UPDATE commerce_seller_orders
                SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP
              WHERE order_id = ?`,
            [order.id]
          );
          await connection.query(
            `INSERT INTO commerce_order_status_history
               (id, order_id, seller_order_id, from_status, to_status, actor_user_id, reason)
             VALUES (?, ?, ?, 'pending_payment', 'confirmed', ?, 'Verified payment provider event')`,
            [randomUUID(), order.id, sellerOrders[0]?.id || null, null]
          );
          for (const userId of [order.customer_user_id, order.seller_user_id]) {
            await enqueueUserNotification(connection, {
              userId,
              category: 'orders',
              eventType: 'order.payment_confirmed',
              title: 'Payment confirmed',
              body: 'The payment provider confirmed payment for this order.',
              targetType: 'order',
              targetId: order.id,
              targetUrl: `/order/${encodeURIComponent(order.id)}`,
              dedupeKey: `order-payment:${eventId}:${userId}`,
            });
          }
        } else {
          await connection.query(
            `UPDATE commerce_orders SET payment_status = 'failed', updated_at = CURRENT_TIMESTAMP
              WHERE id = ? AND status = 'pending_payment'`,
            [order.id]
          );
          await enqueueUserNotification(connection, {
            userId: order.customer_user_id,
            category: 'orders',
            eventType: 'order.payment_failed',
            title: 'Payment update',
            body: 'The payment provider could not confirm payment for this order.',
            targetType: 'order',
            targetId: order.id,
            targetUrl: `/order/${encodeURIComponent(order.id)}`,
            dedupeKey: `order-payment:${eventId}:${order.customer_user_id}`,
          });
        }
      });
      return res.json({ received: true });
    } catch (error) {
      return handleError(res, error, next);
    }
  });
}
