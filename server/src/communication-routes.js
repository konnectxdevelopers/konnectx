import { createHash, randomUUID } from 'node:crypto';
import { createPrivateReadUrl } from './storage.js';
import {
  encryptDeviceToken,
  enqueueUserNotification,
  NOTIFICATION_CATEGORIES,
} from './communication-service.js';

const CONTEXT_TYPES = new Set(['enquiry', 'booking', 'order', 'application', 'proposal']);
const ATTACHMENT_PURPOSES = new Set(['application-resume', 'proposal-attachment']);
const DEFAULT_CATEGORIES = NOTIFICATION_CATEGORIES.map((category) => ({
  category,
  label: ({
    enquiries: 'Enquiries',
    messages: 'Messages',
    bookings: 'Bookings',
    orders: 'Orders',
    applications: 'Applications',
    proposals: 'Proposals',
    moderation: 'Listing updates',
  })[category],
}));

function sendError(res, status, code, message) {
  return res.status(status).json({ code, message });
}

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
}

function errorResponse(res, error, next) {
  if (error.status) return sendError(res, error.status, error.code, error.message);
  return next(error);
}

function pageOptions(query = {}) {
  const page = Math.max(1, Math.min(100000, Number.parseInt(query.page, 10) || 1));
  const limit = Math.max(1, Math.min(50, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, offset: (page - 1) * limit };
}

function safeTargetUrl(value) {
  return typeof value === 'string' && value.startsWith('/') &&
    !value.startsWith('//') && !value.includes('..')
    ? value
    : null;
}

async function withTransaction(pool, callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      error.rollbackErrorCode = rollbackError.code || 'rollback_error';
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function resolveContext(connection, type, id) {
  const queries = {
    enquiry: {
      sql: `SELECT id, sender_user_id AS first_user_id, owner_user_id AS second_user_id
              FROM enquiries WHERE id = ? LIMIT 1`,
      firstRole: 'customer',
      secondRole: 'owner',
      title: 'Enquiry',
    },
    booking: {
      sql: `SELECT id, customer_user_id AS first_user_id, provider_user_id AS second_user_id
              FROM service_bookings WHERE id = ? LIMIT 1`,
      firstRole: 'customer',
      secondRole: 'provider',
      title: 'Service booking',
    },
    order: {
      sql: `SELECT id, customer_user_id AS first_user_id, seller_user_id AS second_user_id
              FROM commerce_orders WHERE id = ? LIMIT 1`,
      firstRole: 'customer',
      secondRole: 'seller',
      title: 'Order',
    },
    application: {
      sql: `SELECT a.id, a.applicant_user_id AS first_user_id,
                   j.employer_user_id AS second_user_id
              FROM applications a JOIN jobs j ON j.id = a.job_id
             WHERE a.id = ? LIMIT 1`,
      firstRole: 'applicant',
      secondRole: 'employer',
      title: 'Job application',
    },
    proposal: {
      sql: `SELECT pp.id, pp.proposer_user_id AS first_user_id,
                   fp.client_user_id AS second_user_id
              FROM project_proposals pp
              JOIN freelance_projects fp ON fp.id = pp.project_id
             WHERE pp.id = ? LIMIT 1`,
      firstRole: 'proposer',
      secondRole: 'client',
      title: 'Project proposal',
    },
  };
  const query = queries[type];
  if (!query) return null;
  const [rows] = await connection.query(query.sql, [id]);
  const record = rows[0];
  if (!record || !record.first_user_id || !record.second_user_id ||
      record.first_user_id === record.second_user_id) return null;
  return {
    id: record.id,
    title: query.title,
    participants: [
      { userId: record.first_user_id, role: query.firstRole },
      { userId: record.second_user_id, role: query.secondRole },
    ],
  };
}

async function requireParticipant(connection, conversationId, userId, lock = false) {
  const [rows] = await connection.query(
    `SELECT c.id, c.context_type, c.context_id, c.context_title
       FROM conversations c
       JOIN conversation_participants cp ON cp.conversation_id = c.id AND cp.user_id = ?
      WHERE c.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [userId, conversationId]
  );
  if (!rows.length) fail(404, 'conversation_not_found', 'Conversation was not found.');
  return rows[0];
}

export function registerCommunicationRoutes(router, { pool, config, authenticate }) {
  router.post('/messages/conversations', authenticate, async (req, res, next) => {
    try {
      const { contextType, contextId } = req.body || {};
      if (!CONTEXT_TYPES.has(contextType) || typeof contextId !== 'string' || !contextId.trim()) {
        return sendError(res, 400, 'invalid_context', 'Choose a supported interaction to start a conversation.');
      }
      const result = await withTransaction(pool, async (connection) => {
        const [existingRows] = await connection.query(
          `SELECT c.id FROM conversations c
            JOIN conversation_participants cp ON cp.conversation_id = c.id AND cp.user_id = ?
            WHERE c.context_type = ? AND c.context_id = ? LIMIT 1`,
          [req.auth.userId, contextType, contextId.trim()]
        );
        if (existingRows.length) return { id: existingRows[0].id, created: false };

        const context = await resolveContext(connection, contextType, contextId.trim());
        if (!context || !context.participants.some((item) => item.userId === req.auth.userId)) {
          fail(404, 'interaction_not_found', 'This interaction is not available to your account.');
        }
        const conversationId = randomUUID();
        await connection.query(
          `INSERT IGNORE INTO conversations
             (id, context_type, context_id, context_title, created_by_user_id)
           VALUES (?, ?, ?, ?, ?)`,
          [conversationId, contextType, contextId.trim(), context.title, req.auth.userId]
        );
        const [savedRows] = await connection.query(
          'SELECT id FROM conversations WHERE context_type = ? AND context_id = ? LIMIT 1',
          [contextType, contextId.trim()]
        );
        const savedId = savedRows[0]?.id;
        if (!savedId) fail(500, 'conversation_create_failed', 'Conversation could not be created.');
        for (const participant of context.participants) {
          await connection.query(
            `INSERT IGNORE INTO conversation_participants
               (conversation_id, user_id, participant_role)
             VALUES (?, ?, ?)`,
            [savedId, participant.userId, participant.role]
          );
        }
        return { id: savedId, created: savedId === conversationId };
      });
      return res.status(result.created ? 201 : 200).json({ conversation: { id: result.id } });
    } catch (error) {
      return errorResponse(res, error, next);
    }
  });

  router.get('/messages/conversations', authenticate, async (req, res, next) => {
    try {
      const { page, limit, offset } = pageOptions(req.query);
      const [rows] = await pool.query(
        `SELECT c.id, c.context_type AS contextType, c.context_id AS contextId,
                c.context_title AS contextTitle, c.created_at AS createdAt,
                c.last_message_at AS lastMessageAt,
                peer.user_id AS peerUserId, u.name AS peerName,
                (SELECT COUNT(*) FROM messages unread
                  WHERE unread.conversation_id = c.id
                    AND unread.sender_user_id != ?
                    AND unread.read_at IS NULL) AS unreadCount
           FROM conversations c
           JOIN conversation_participants mine
             ON mine.conversation_id = c.id AND mine.user_id = ?
           LEFT JOIN conversation_participants peer
             ON peer.conversation_id = c.id AND peer.user_id != ?
           LEFT JOIN users u ON u.id = peer.user_id
          ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC
          LIMIT ? OFFSET ?`,
        [req.auth.userId, req.auth.userId, req.auth.userId, limit, offset]
      );
      let latestMessages = [];
      if (rows.length) {
        const conversationIds = rows.map((row) => row.id);
        const placeholders = conversationIds.map(() => '?').join(', ');
        const [messageRows] = await pool.query(
          `SELECT id, conversation_id AS conversationId, body, created_at AS createdAt
             FROM (
               SELECT id, conversation_id, body, created_at,
                      ROW_NUMBER() OVER (
                        PARTITION BY conversation_id
                        ORDER BY created_at DESC, id DESC
                      ) AS message_rank
                 FROM messages
                WHERE conversation_id IN (${placeholders})
             ) ranked_messages
            WHERE message_rank = 1`,
          conversationIds
        );
        latestMessages = messageRows;
      }
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM conversation_participants WHERE user_id = ?',
        [req.auth.userId]
      );
      const total = Number(countRows[0]?.total || 0);
      const latestMessagesByConversation = new Map(
        latestMessages.map((message) => [message.conversationId, message])
      );
      return res.json({
        conversations: rows.map((row) => ({
          ...row,
          lastMessageId: latestMessagesByConversation.get(row.id)?.id || null,
          lastMessageBody: latestMessagesByConversation.get(row.id)?.body || null,
          lastMessageCreatedAt: latestMessagesByConversation.get(row.id)?.createdAt || null,
          unreadCount: Number(row.unreadCount || 0),
          peerName: row.peerName || 'KonnectX member',
          lastMessagePreview: latestMessagesByConversation.has(row.id)
            ? (latestMessagesByConversation.get(row.id).body || 'Attachment').slice(0, 120)
            : null,
        })),
        pagination: { page, limit, total, hasMore: offset + rows.length < total },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/messages/conversations/:id/messages', authenticate, async (req, res, next) => {
    try {
      const { page, limit, offset } = pageOptions(req.query);
      const conversation = await requireParticipant(pool, req.params.id, req.auth.userId);
      let rows;
      let hasMore = false;
      if (req.query.afterId) {
        const [cursorRows] = await pool.query(
          `SELECT created_at AS createdAt FROM messages
            WHERE id = ? AND conversation_id = ? LIMIT 1`,
          [String(req.query.afterId), conversation.id]
        );
        if (!cursorRows.length) return sendError(res, 400, 'invalid_message_cursor', 'Message cursor is invalid.');
        const cursorDate = cursorRows[0].createdAt;
        const [pageRows] = await pool.query(
          `SELECT id, sender_user_id AS senderUserId, body,
                  delivered_at AS deliveredAt, read_at AS readAt, created_at AS createdAt
             FROM messages
            WHERE conversation_id = ?
              AND (created_at > ? OR (created_at = ? AND id > ?))
            ORDER BY created_at, id LIMIT ?`,
          [conversation.id, cursorDate, cursorDate, String(req.query.afterId), limit + 1]
        );
        hasMore = pageRows.length > limit;
        rows = hasMore ? pageRows.slice(0, limit) : pageRows;
      } else {
        const [pageRows] = await pool.query(
          `SELECT id, sender_user_id AS senderUserId, body,
                  delivered_at AS deliveredAt, read_at AS readAt, created_at AS createdAt
             FROM messages WHERE conversation_id = ?
            ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
          [conversation.id, limit, offset]
        );
        rows = pageRows.reverse();
        const [countRows] = await pool.query(
          'SELECT COUNT(*) AS total FROM messages WHERE conversation_id = ?',
          [conversation.id]
        );
        hasMore = offset + rows.length < Number(countRows[0]?.total || 0);
      }

      const ids = rows.map((row) => row.id);
      const attachments = new Map();
      if (ids.length) {
        const placeholders = ids.map(() => '?').join(', ');
        const [attachmentRows] = await pool.query(
          `SELECT id, message_id AS messageId, file_name AS fileName,
                  content_type AS contentType, byte_size AS byteSize
             FROM message_attachments WHERE message_id IN (${placeholders})
            ORDER BY created_at, id`,
          ids
        );
        for (const attachment of attachmentRows) {
          if (!attachments.has(attachment.messageId)) attachments.set(attachment.messageId, []);
          attachments.get(attachment.messageId).push({
            ...attachment,
            byteSize: Number(attachment.byteSize),
          });
        }
        await pool.query(
          `UPDATE messages SET delivered_at = COALESCE(delivered_at, UTC_TIMESTAMP(3))
            WHERE conversation_id = ? AND sender_user_id != ?
              AND id IN (${placeholders})`,
          [conversation.id, req.auth.userId, ...ids]
        );
      }
      const messages = rows.map((row) => {
        const deliveredAt = row.deliveredAt ||
          (row.senderUserId !== req.auth.userId ? new Date().toISOString() : null);
        return {
          ...row,
          deliveredAt,
          status: row.readAt ? 'read' : deliveredAt ? 'delivered' : 'sent',
          attachments: attachments.get(row.id) || [],
        };
      });
      return res.json({
        conversation: {
          id: conversation.id,
          contextType: conversation.context_type,
          contextTitle: conversation.context_title,
        },
        messages,
        pagination: { page, limit, hasMore },
      });
    } catch (error) {
      return errorResponse(res, error, next);
    }
  });

  router.post('/messages/conversations/:id/messages', authenticate, async (req, res, next) => {
    try {
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const attachmentInput = req.body?.attachments === undefined ? [] : req.body.attachments;
      if (!Array.isArray(attachmentInput) || attachmentInput.length > 5) {
        return sendError(res, 400, 'invalid_attachments', 'Attach no more than five files.');
      }
      const attachmentIds = [];
      const attachmentNames = new Map();
      for (const item of attachmentInput) {
        const mediaAssetId = typeof item?.mediaAssetId === 'string' ? item.mediaAssetId.trim() : '';
        const fileName = typeof item?.fileName === 'string' ? item.fileName.trim().slice(0, 255) : '';
        if (!mediaAssetId || attachmentIds.includes(mediaAssetId)) {
          return sendError(res, 400, 'invalid_attachments', 'Attachment references must be unique.');
        }
        attachmentIds.push(mediaAssetId);
        attachmentNames.set(mediaAssetId, fileName || 'Message attachment');
      }
      if ((!body && !attachmentIds.length) || body.length > 4000) {
        return sendError(res, 400, 'invalid_message', 'Enter a message up to 4,000 characters or attach a file.');
      }
      const idempotencyKey = req.get?.('idempotency-key') || req.body?.idempotencyKey;
      if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
        return sendError(res, 400, 'idempotency_key_required', 'A valid message request key is required.');
      }
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ body, attachmentIds }))
        .digest('hex');
      const result = await withTransaction(pool, async (connection) => {
        const [locked] = await connection.query(
          'SELECT id FROM conversations WHERE id = ? LIMIT 1 FOR UPDATE',
          [req.params.id]
        );
        if (!locked.length) fail(404, 'conversation_not_found', 'Conversation was not found.');
        const conversation = await requireParticipant(
          connection,
          req.params.id,
          req.auth.userId
        );
        const [existingRows] = await connection.query(
          `SELECT id, request_hash FROM messages
            WHERE conversation_id = ? AND sender_user_id = ? AND idempotency_key = ?
            LIMIT 1`,
          [conversation.id, req.auth.userId, idempotencyKey]
        );
        if (existingRows.length) {
          if (existingRows[0].request_hash !== requestHash) {
            fail(409, 'idempotency_conflict', 'This message request key was already used.');
          }
          return { id: existingRows[0].id, replayed: true };
        }

        let assets = [];
        if (attachmentIds.length) {
          const placeholders = attachmentIds.map(() => '?').join(', ');
          const [assetRows] = await connection.query(
            `SELECT id, object_key, content_type, byte_size, purpose
               FROM media_assets
              WHERE id IN (${placeholders}) AND user_id = ? AND status = 'pending'
              FOR UPDATE`,
            [...attachmentIds, req.auth.userId]
          );
          assets = assetRows;
          if (assets.length !== attachmentIds.length ||
              assets.some((asset) =>
                !ATTACHMENT_PURPOSES.has(asset.purpose) ||
                Number(asset.byte_size) > config.maxUploadBytes
              )) {
            fail(400, 'invalid_attachments', 'One or more uploaded files are unavailable for messaging.');
          }
        }
        const messageId = randomUUID();
        await connection.query(
          `INSERT INTO messages
             (id, conversation_id, sender_user_id, body, idempotency_key, request_hash)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [messageId, conversation.id, req.auth.userId, body || null, idempotencyKey, requestHash]
        );
        for (const asset of assets) {
          await connection.query(
            `INSERT INTO message_attachments
               (id, message_id, media_asset_id, object_key, file_name, content_type, byte_size)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              randomUUID(),
              messageId,
              asset.id,
              asset.object_key,
              attachmentNames.get(asset.id),
              asset.content_type,
              asset.byte_size,
            ]
          );
          await connection.query(
            `UPDATE media_assets SET status = 'attached', expires_at = NULL WHERE id = ?`,
            [asset.id]
          );
        }
        await connection.query(
          `UPDATE conversations SET last_message_at = UTC_TIMESTAMP(3) WHERE id = ?`,
          [conversation.id]
        );
        const [recipients] = await connection.query(
          `SELECT user_id FROM conversation_participants
            WHERE conversation_id = ? AND user_id != ?`,
          [conversation.id, req.auth.userId]
        );
        for (const recipient of recipients) {
          await enqueueUserNotification(connection, {
            userId: recipient.user_id,
            category: 'messages',
            eventType: 'message.received',
            title: 'New message',
            body: 'You received a new message.',
            targetType: 'conversation',
            targetId: conversation.id,
            targetUrl: `/conversation/${encodeURIComponent(conversation.id)}`,
            dedupeKey: `message:${messageId}`,
          });
        }
        return { id: messageId, replayed: false };
      });
      const [messageRows] = await pool.query(
        `SELECT id, conversation_id AS conversationId, sender_user_id AS senderUserId,
                body, delivered_at AS deliveredAt, read_at AS readAt, created_at AS createdAt
           FROM messages WHERE id = ? LIMIT 1`,
        [result.id]
      );
      return res.status(result.replayed ? 200 : 201).json({
        message: { ...messageRows[0], status: 'sent', attachments: [] },
        replayed: result.replayed,
      });
    } catch (error) {
      return errorResponse(res, error, next);
    }
  });

  router.post('/messages/conversations/:id/read', authenticate, async (req, res, next) => {
    try {
      const conversation = await requireParticipant(pool, req.params.id, req.auth.userId);
      const messageId = req.body?.messageId;
      if (messageId !== undefined && typeof messageId !== 'string') {
        return sendError(res, 400, 'invalid_read_cursor', 'A valid message cursor is required.');
      }
      let cursor;
      let cursorId;
      if (messageId) {
        const [rows] = await pool.query(
          `SELECT id, created_at AS createdAt FROM messages
            WHERE id = ? AND conversation_id = ? LIMIT 1`,
          [messageId, conversation.id]
        );
        if (!rows.length) return sendError(res, 400, 'invalid_read_cursor', 'Message cursor is invalid.');
        cursor = rows[0].createdAt;
        cursorId = rows[0].id;
      } else {
        const [rows] = await pool.query(
          `SELECT created_at AS createdAt FROM messages
            WHERE conversation_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
          [conversation.id]
        );
        cursor = rows[0]?.createdAt;
      }
      if (!cursor) return res.json({ updated: 0 });
      const readBoundary = cursorId
        ? '(created_at < ? OR (created_at = ? AND id <= ?))'
        : 'created_at <= ?';
      const readParams = cursorId
        ? [conversation.id, req.auth.userId, cursor, cursor, cursorId]
        : [conversation.id, req.auth.userId, cursor];
      const [result] = await pool.query(
        `UPDATE messages SET read_at = COALESCE(read_at, UTC_TIMESTAMP(3)),
                             delivered_at = COALESCE(delivered_at, UTC_TIMESTAMP(3))
          WHERE conversation_id = ? AND sender_user_id != ? AND ${readBoundary}`,
        readParams
      );
      await pool.query(
        `UPDATE conversation_participants
            SET last_read_at = UTC_TIMESTAMP(3)
          WHERE conversation_id = ? AND user_id = ?`,
        [conversation.id, req.auth.userId]
      );
      return res.json({ updated: result.affectedRows });
    } catch (error) {
      return errorResponse(res, error, next);
    }
  });

  router.get('/messages/conversations/:id/attachments/:attachmentId/url', authenticate, async (req, res, next) => {
    try {
      const conversation = await requireParticipant(pool, req.params.id, req.auth.userId);
      const [rows] = await pool.query(
        `SELECT ma.object_key AS objectKey
           FROM message_attachments ma
           JOIN messages m ON m.id = ma.message_id
          WHERE ma.id = ? AND m.conversation_id = ? LIMIT 1`,
        [req.params.attachmentId, conversation.id]
      );
      if (!rows.length) return sendError(res, 404, 'attachment_not_found', 'Attachment was not found.');
      const url = await createPrivateReadUrl(config, rows[0].objectKey);
      if (!url) return sendError(res, 503, 'storage_unavailable', 'Private file storage is not configured.');
      return res.json({ url, expiresIn: config.uploadUrlTtlSeconds });
    } catch (error) {
      return errorResponse(res, error, next);
    }
  });

  router.get('/notifications', authenticate, async (req, res, next) => {
    try {
      const { page, limit, offset } = pageOptions(req.query);
      const unreadOnly = req.query.unreadOnly === 'true';
      const where = unreadOnly ? ' AND read_at IS NULL' : '';
      const [rows] = await pool.query(
        `SELECT id, category, event_type AS eventType, title, body,
                target_type AS targetType, target_id AS targetId,
                target_url AS targetUrl, read_at AS readAt, created_at AS createdAt
           FROM notifications WHERE user_id = ?${where}
          ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [req.auth.userId, limit, offset]
      );
      const [countRows] = await pool.query(
        `SELECT COUNT(*) AS total FROM notifications WHERE user_id = ?${where}`,
        [req.auth.userId]
      );
      const [unreadRows] = await pool.query(
        'SELECT COUNT(*) AS unreadCount FROM notifications WHERE user_id = ? AND read_at IS NULL',
        [req.auth.userId]
      );
      const total = Number(countRows[0]?.total || 0);
      return res.json({
        notifications: rows.map((row) => ({
          ...row,
          targetUrl: safeTargetUrl(row.targetUrl),
          isRead: Boolean(row.readAt),
        })),
        unreadCount: Number(unreadRows[0]?.unreadCount || 0),
        pagination: { page, limit, total, hasMore: offset + rows.length < total },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.patch('/notifications/:id', authenticate, async (req, res, next) => {
    try {
      const action = req.body?.action;
      if (!['mark_read', 'mark_unread'].includes(action)) {
        return sendError(res, 400, 'invalid_notification_action', 'Choose read or unread.');
      }
      const [result] = await pool.query(
        `UPDATE notifications SET read_at = ${action === 'mark_read' ? 'UTC_TIMESTAMP(3)' : 'NULL'}
          WHERE id = ? AND user_id = ?`,
        [req.params.id, req.auth.userId]
      );
      if (!result.affectedRows) {
        const [rows] = await pool.query(
          'SELECT id FROM notifications WHERE id = ? AND user_id = ? LIMIT 1',
          [req.params.id, req.auth.userId]
        );
        if (!rows.length) {
          return sendError(res, 404, 'notification_not_found', 'Notification was not found.');
        }
      }
      return res.json({ updated: true, isRead: action === 'mark_read' });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/notifications/read-all', authenticate, async (req, res, next) => {
    try {
      const [result] = await pool.query(
        `UPDATE notifications SET read_at = UTC_TIMESTAMP(3)
          WHERE user_id = ? AND read_at IS NULL`,
        [req.auth.userId]
      );
      return res.json({ updated: result.affectedRows });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/notifications/preferences', authenticate, async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT category, email_enabled AS emailEnabled, push_enabled AS pushEnabled
           FROM notification_preferences WHERE user_id = ?`,
        [req.auth.userId]
      );
      const saved = new Map(rows.map((row) => [row.category, row]));
      return res.json({
        preferences: DEFAULT_CATEGORIES.map(({ category, label }) => {
          const preference = saved.get(category);
          return {
            category,
            label,
            inAppEnabled: true,
            emailEnabled: Boolean(preference?.emailEnabled),
            pushEnabled: Boolean(preference?.pushEnabled),
          };
        }),
        channels: {
          emailAvailable: true,
          pushAvailable: Boolean(config.notifications?.pushEnabled),
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.patch('/notifications/preferences', authenticate, async (req, res, next) => {
    try {
      const { category, emailEnabled, pushEnabled } = req.body || {};
      if (!NOTIFICATION_CATEGORIES.includes(category) ||
          typeof emailEnabled !== 'boolean' || typeof pushEnabled !== 'boolean') {
        return sendError(res, 400, 'invalid_preferences', 'Choose a category and valid channel settings.');
      }
      if (pushEnabled && !config.notifications?.pushEnabled) {
        return sendError(res, 409, 'push_not_configured', 'Push notifications are not configured for this app yet.');
      }
      await pool.query(
        `INSERT INTO notification_preferences
           (user_id, category, email_enabled, push_enabled)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           email_enabled = VALUES(email_enabled),
           push_enabled = VALUES(push_enabled),
           updated_at = CURRENT_TIMESTAMP`,
        [req.auth.userId, category, emailEnabled, pushEnabled]
      );
      return res.json({ category, inAppEnabled: true, emailEnabled, pushEnabled });
    } catch (error) {
      return next(error);
    }
  });

  router.patch('/notifications/preferences/push', authenticate, async (req, res, next) => {
    try {
      const { enabled } = req.body || {};
      if (typeof enabled !== 'boolean') {
        return sendError(res, 400, 'invalid_preferences', 'Choose whether push notifications are enabled.');
      }
      if (enabled && !config.notifications?.pushEnabled) {
        return sendError(res, 409, 'push_not_configured', 'Push notifications are not configured for this app yet.');
      }
      const values = NOTIFICATION_CATEGORIES.map(() => '(?, ?, FALSE, ?)').join(', ');
      const params = NOTIFICATION_CATEGORIES.flatMap((category) => [
        req.auth.userId,
        category,
        enabled,
      ]);
      await withTransaction(pool, async (connection) => {
        await connection.query(
          `INSERT INTO notification_preferences
             (user_id, category, email_enabled, push_enabled)
           VALUES ${values}
           ON DUPLICATE KEY UPDATE
             push_enabled = VALUES(push_enabled),
             updated_at = CURRENT_TIMESTAMP`,
          params
        );
      });
      return res.json({ updated: true, pushEnabled: enabled });
    } catch (error) {
      return errorResponse(res, error, next);
    }
  });

  router.get('/notifications/devices', authenticate, async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT id, platform, is_active AS isActive, last_seen_at AS lastSeenAt,
                created_at AS createdAt
           FROM device_tokens WHERE user_id = ? ORDER BY last_seen_at DESC`,
        [req.auth.userId]
      );
      return res.json({
        devices: rows.map((row) => ({ ...row, isActive: Boolean(row.isActive) })),
        pushAvailable: Boolean(config.notifications?.pushEnabled),
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/notifications/devices', authenticate, async (req, res, next) => {
    try {
      const { token, platform } = req.body || {};
      if (!config.notifications?.pushEnabled) {
        return sendError(res, 503, 'push_not_configured', 'Push notifications are not configured for this app yet.');
      }
      if (typeof token !== 'string' ||
          !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{1,200}\]$/.test(token) ||
          !['ios', 'android'].includes(platform)) {
        return sendError(res, 400, 'invalid_device_token', 'A valid Expo push token and platform are required.');
      }
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const encryptedToken = encryptDeviceToken(
        token,
        config.notifications.tokenEncryptionKey
      );
      const id = randomUUID();
      await pool.query(
        `INSERT INTO device_tokens
           (id, user_id, token_hash, token_value, platform, is_active, last_seen_at)
         VALUES (?, ?, ?, ?, ?, TRUE, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), token_value = VALUES(token_value),
           platform = VALUES(platform), is_active = TRUE, last_seen_at = UTC_TIMESTAMP(3)`,
        [id, req.auth.userId, tokenHash, encryptedToken, platform]
      );
      const [rows] = await pool.query('SELECT id FROM device_tokens WHERE token_hash = ? LIMIT 1', [tokenHash]);
      return res.status(201).json({ deviceId: rows[0]?.id });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/notifications/devices/:id', authenticate, async (req, res, next) => {
    try {
      const [result] = await pool.query(
        `UPDATE device_tokens SET is_active = FALSE
          WHERE id = ? AND user_id = ?`,
        [req.params.id, req.auth.userId]
      );
      if (!result.affectedRows) return sendError(res, 404, 'device_not_found', 'Device was not found.');
      return res.json({ removed: true });
    } catch (error) {
      return next(error);
    }
  });
}
