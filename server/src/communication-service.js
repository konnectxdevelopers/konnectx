import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';

export const NOTIFICATION_CATEGORIES = [
  'enquiries',
  'messages',
  'bookings',
  'orders',
  'applications',
  'proposals',
  'moderation',
];

export async function enqueueUserNotification(connection, {
  userId,
  category,
  eventType,
  title,
  body,
  targetType = null,
  targetId = null,
  targetUrl = null,
  dedupeKey,
}) {
  if (!userId || !NOTIFICATION_CATEGORIES.includes(category) ||
      typeof eventType !== 'string' || typeof dedupeKey !== 'string') {
    throw new Error('Invalid internal notification event.');
  }
  const notificationId = randomUUID();
  const [insertResult] = await connection.query(
    `INSERT INTO notifications
       (id, user_id, category, event_type, title, body,
        target_type, target_id, target_url, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [
      notificationId,
      userId,
      category,
      eventType,
      String(title).slice(0, 180),
      String(body).slice(0, 500),
      targetType,
      targetId,
      targetUrl,
      dedupeKey.slice(0, 180),
    ]
  );
  let savedId = notificationId;
  if (insertResult?.affectedRows === 0) {
    const [notifications] = await connection.query(
      'SELECT id FROM notifications WHERE user_id = ? AND dedupe_key = ? LIMIT 1',
      [userId, dedupeKey.slice(0, 180)]
    );
    savedId = notifications[0]?.id;
    if (!savedId) throw new Error('Notification deduplication could not be confirmed.');
  }

  const [preferences] = await connection.query(
    `SELECT email_enabled, push_enabled FROM notification_preferences
      WHERE user_id = ? AND category = ? LIMIT 1`,
    [userId, category]
  );
  const preference = preferences[0];
  if (preference?.email_enabled) {
    await connection.query(
      `INSERT IGNORE INTO notification_deliveries
         (id, notification_id, user_id, channel, target_key)
       VALUES (?, ?, ?, 'email', 'email')`,
      [randomUUID(), savedId, userId]
    );
  }
  if (preference?.push_enabled) {
    const [devices] = await connection.query(
      `SELECT id FROM device_tokens WHERE user_id = ? AND is_active = TRUE`,
      [userId]
    );
    for (const device of devices) {
      await connection.query(
        `INSERT IGNORE INTO notification_deliveries
           (id, notification_id, user_id, channel, target_key, device_token_id)
         VALUES (?, ?, ?, 'push', ?, ?)`,
        [randomUUID(), savedId, userId, `device:${device.id}`, device.id]
      );
    }
  }
  return savedId;
}

function providerErrorCode(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,120}$/.test(value)
    ? value
    : 'provider_error';
}

export function encryptDeviceToken(token, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    'aes-256-gcm',
    createHash('sha256').update(secret).digest(),
    iv
  );
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

export function decryptDeviceToken(encryptedToken, secret) {
  const [ivValue, tagValue, encryptedValue] = String(encryptedToken || '').split('.');
  if (!ivValue || !tagValue || !encryptedValue || !secret) {
    throw new Error('device_token_unreadable');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    createHash('sha256').update(secret).digest(),
    Buffer.from(ivValue, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

async function setDeliveryFailure(pool, row, code, permanent = false) {
  const attempts = Number(row.attempt_count || 0);
  if (permanent || attempts >= 5) {
    await pool.query(
      `UPDATE notification_deliveries
          SET status = 'failed', claimed_at = NULL, available_at = NULL, last_error = ?
        WHERE id = ? AND status = 'sending'`,
      [providerErrorCode(code), row.id]
    );
    return;
  }
  const retrySeconds = Math.min(60 * (2 ** Math.max(0, attempts - 1)), 60 * 60);
  await pool.query(
    `UPDATE notification_deliveries
        SET status = 'queued', claimed_at = NULL,
            available_at = TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(3)), last_error = ?
      WHERE id = ? AND status = 'sending'`,
    [retrySeconds, providerErrorCode(code), row.id]
  );
}

async function deliverOne(pool, id, { sendNotificationEmail, pushConfig, fetcher }) {
  const [claim] = await pool.query(
    `UPDATE notification_deliveries
        SET status = 'sending', attempt_count = attempt_count + 1,
            claimed_at = UTC_TIMESTAMP(3), last_error = NULL
      WHERE id = ? AND status = 'queued'
        AND (available_at IS NULL OR available_at <= UTC_TIMESTAMP(3))`,
    [id]
  );
  if (!claim.affectedRows) return false;

  const [rows] = await pool.query(
    `SELECT d.id, d.channel, d.attempt_count, d.device_token_id,
            n.title, n.body, n.target_url,
            u.email, dt.token_value
       FROM notification_deliveries d
       JOIN notifications n ON n.id = d.notification_id
       JOIN users u ON u.id = d.user_id
       LEFT JOIN device_tokens dt ON dt.id = d.device_token_id
      WHERE d.id = ? LIMIT 1`,
    [id]
  );
  const row = rows[0];
  if (!row) return false;

  if (row.channel === 'email') {
    if (typeof sendNotificationEmail !== 'function' || !row.email) {
      await setDeliveryFailure(pool, row, 'email_unavailable', true);
      return false;
    }
    try {
      await sendNotificationEmail({
        to: row.email,
        title: row.title,
        body: row.body,
      });
    } catch (error) {
      await setDeliveryFailure(pool, row, error.code || error.message || 'email_provider_error');
      return false;
    }
    await pool.query(
      `UPDATE notification_deliveries
          SET status = 'accepted_by_provider', claimed_at = NULL, available_at = NULL
        WHERE id = ? AND status = 'sending'`,
      [id]
    );
    return true;
  }

  if (row.channel !== 'push' || !pushConfig?.pushEnabled || !row.token_value) {
    await pool.query(
      `UPDATE notification_deliveries
          SET status = 'skipped', claimed_at = NULL, available_at = NULL,
              last_error = 'push_not_configured'
        WHERE id = ? AND status = 'sending'`,
      [id]
    );
    return false;
  }

  let response;
  let payload;
  let ticket;
  try {
    const token = decryptDeviceToken(row.token_value, pushConfig.tokenEncryptionKey);
    response = await fetcher('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pushConfig.expoAccessToken}`,
      },
      body: JSON.stringify({
        to: token,
        title: row.title,
        body: row.body,
        sound: 'default',
        priority: 'high',
        channelId: 'default',
        data: row.target_url ? { url: row.target_url } : {},
      }),
    });
    payload = await response.json();
    ticket = payload?.data;
  } catch (error) {
    if (error.message === 'device_token_unreadable' && row.device_token_id) {
      await pool.query('UPDATE device_tokens SET is_active = FALSE WHERE id = ?', [row.device_token_id]);
      await setDeliveryFailure(pool, row, 'device_token_unreadable', true);
      return false;
    }
    await setDeliveryFailure(pool, row, error.code || error.message || 'push_provider_error');
    return false;
  }
  if (!response.ok || ticket?.status !== 'ok') {
    const code = providerErrorCode(ticket?.details?.error || payload?.errors?.[0]?.code);
    if (code === 'DeviceNotRegistered' && row.device_token_id) {
      await pool.query(
        'UPDATE device_tokens SET is_active = FALSE WHERE id = ?',
        [row.device_token_id]
      );
      await setDeliveryFailure(pool, row, code, true);
      return false;
    }
    await setDeliveryFailure(pool, row, code);
    return false;
  }
  await pool.query(
    `UPDATE notification_deliveries
        SET status = 'accepted_by_provider', claimed_at = NULL,
            available_at = TIMESTAMPADD(MINUTE, 15, UTC_TIMESTAMP(3)),
            provider_ticket_id = ?, last_error = NULL
      WHERE id = ? AND status = 'sending'`,
    [ticket.id || null, id]
  );
  return true;
}

async function checkPushReceipts(pool, pushConfig, fetcher) {
  if (!pushConfig?.pushEnabled) return 0;
  const [pending] = await pool.query(
    `SELECT id, device_token_id, provider_ticket_id
       FROM notification_deliveries
      WHERE channel = 'push' AND status = 'accepted_by_provider'
        AND provider_ticket_id IS NOT NULL AND available_at <= UTC_TIMESTAMP(3)
      ORDER BY available_at LIMIT 100`
  );
  if (!pending.length) return 0;
  const claimed = [];
  for (const row of pending) {
    const [result] = await pool.query(
      `UPDATE notification_deliveries
          SET status = 'checking_receipt', claimed_at = UTC_TIMESTAMP(3)
        WHERE id = ? AND status = 'accepted_by_provider'
          AND available_at <= UTC_TIMESTAMP(3)`,
      [row.id]
    );
    if (result.affectedRows) claimed.push(row);
  }
  if (!claimed.length) return 0;

  let response;
  let payload;
  try {
    response = await fetcher('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pushConfig.expoAccessToken}`,
      },
      body: JSON.stringify({ ids: claimed.map((row) => row.provider_ticket_id) }),
    });
    payload = await response.json();
  } catch {
    for (const row of claimed) {
      await pool.query(
        `UPDATE notification_deliveries
            SET status = 'accepted_by_provider', claimed_at = NULL,
                available_at = TIMESTAMPADD(MINUTE, 30, UTC_TIMESTAMP(3)),
                last_error = 'expo_receipt_request_failed'
          WHERE id = ? AND status = 'checking_receipt'`,
        [row.id]
      );
    }
    return 0;
  }
  if (!response.ok || !payload?.data) {
    for (const row of claimed) {
      await pool.query(
        `UPDATE notification_deliveries
            SET status = 'accepted_by_provider', claimed_at = NULL,
                available_at = TIMESTAMPADD(MINUTE, 30, UTC_TIMESTAMP(3)),
                last_error = 'expo_receipt_request_failed'
          WHERE id = ? AND status = 'checking_receipt'`,
        [row.id]
      );
    }
    return 0;
  }
  for (const row of claimed) {
    const receipt = payload.data[row.provider_ticket_id];
    if (!receipt) {
      await pool.query(
        `UPDATE notification_deliveries
            SET status = 'accepted_by_provider', claimed_at = NULL,
                available_at = TIMESTAMPADD(MINUTE, 30, UTC_TIMESTAMP(3)),
                last_error = 'expo_receipt_pending'
          WHERE id = ? AND status = 'checking_receipt'`,
        [row.id]
      );
    } else if (receipt.status === 'ok') {
      await pool.query(
        `UPDATE notification_deliveries
            SET status = 'accepted_by_platform', claimed_at = NULL,
                available_at = NULL, last_error = NULL
          WHERE id = ? AND status = 'checking_receipt'`,
        [row.id]
      );
    } else {
      const code = providerErrorCode(receipt.details?.error || receipt.message);
      if (code === 'DeviceNotRegistered' && row.device_token_id) {
        await pool.query(
          'UPDATE device_tokens SET is_active = FALSE WHERE id = ?',
          [row.device_token_id]
        );
      }
      await pool.query(
        `UPDATE notification_deliveries
            SET status = 'failed', claimed_at = NULL, available_at = NULL, last_error = ?
          WHERE id = ? AND status = 'checking_receipt'`,
        [code, row.id]
      );
    }
  }
  return claimed.length;
}

export async function processNotificationDeliveries(pool, {
  sendNotificationEmail,
  pushConfig,
  fetcher = globalThis.fetch,
} = {}) {
  await pool.query(
    `UPDATE notification_deliveries
        SET status = 'queued', claimed_at = NULL,
            available_at = UTC_TIMESTAMP(3), last_error = 'delivery_recovered'
      WHERE status = 'sending' AND claimed_at < TIMESTAMPADD(MINUTE, -5, UTC_TIMESTAMP(3))`
  );
  await pool.query(
    `UPDATE notification_deliveries
        SET status = 'accepted_by_provider', claimed_at = NULL,
            available_at = TIMESTAMPADD(MINUTE, 30, UTC_TIMESTAMP(3)),
            last_error = 'receipt_recovered'
      WHERE status = 'checking_receipt'
        AND claimed_at < TIMESTAMPADD(MINUTE, -5, UTC_TIMESTAMP(3))`
  );
  const [queued] = await pool.query(
    `SELECT id FROM notification_deliveries
      WHERE status = 'queued' AND (available_at IS NULL OR available_at <= UTC_TIMESTAMP(3))
      ORDER BY created_at LIMIT 25`
  );
  let processed = 0;
  for (const row of queued) {
    if (await deliverOne(pool, row.id, { sendNotificationEmail, pushConfig, fetcher })) {
      processed += 1;
    }
  }
  await checkPushReceipts(pool, pushConfig, fetcher);
  return processed;
}
