import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptDeviceToken,
  encryptDeviceToken,
  NOTIFICATION_CATEGORIES,
  processNotificationDeliveries,
} from '../src/communication-service.js';
import { registerCommunicationRoutes } from '../src/communication-routes.js';

const config = {
  jwtSecret: 'phase17-test-secret-that-is-long-enough',
  maxUploadBytes: 25000000,
  uploadUrlTtlSeconds: 300,
  notifications: { pushEnabled: false },
  b2: {},
};

function createRouteCaller(pool, routeConfig = config) {
  const handlers = new Map();
  const router = {};
  for (const method of ['get', 'post', 'patch', 'delete']) {
    router[method] = (path, ...callbacks) => handlers.set(`${method.toUpperCase()} ${path}`, callbacks);
  }
  registerCommunicationRoutes(router, {
    pool,
    config: routeConfig,
    authenticate: (req, res, next) => next(),
  });
  return async (method, path, req = {}) => {
    const callbacks = handlers.get(`${method.toUpperCase()} ${path}`);
    assert.ok(callbacks, `Expected route ${method.toUpperCase()} ${path}`);
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    const request = { params: {}, query: {}, body: {}, get: () => undefined, ...req };
    let index = 0;
    const next = async (error) => {
      if (error) throw error;
      index += 1;
      if (index < callbacks.length) await callbacks[index](request, res, next);
    };
    await callbacks[0](request, res, next);
    return res;
  };
}

function createCommunicationPool() {
  const interactions = new Map([
    ['enquiry:enquiry-1', {
      id: 'enquiry-1',
      first_user_id: 'customer-1',
      second_user_id: 'owner-1',
    }],
  ]);
  const conversations = new Map();
  const participants = new Map();
  const messages = new Map();
  const notifications = [];
  const notificationDeliveries = [];
  const notificationPreferenceWrites = [];
  const pool = {
    interactions,
    conversations,
    participants,
    messages,
    notifications,
    notificationDeliveries,
    notificationPreferenceWrites,
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT c.id, c.context_type, c.context_id')) {
        const [conversationId, userId] = [params[1], params[0]];
        const conversation = conversations.get(conversationId);
        const members = participants.get(conversationId) || [];
        return [conversation && members.includes(userId) ? [{
          id: conversationId,
          context_type: conversation.context_type,
          context_id: conversation.context_id,
          context_title: conversation.context_title,
        }] : []];
      }
      if (normalized.startsWith('SELECT id, category, event_type AS eventType')) {
        const [userId] = params;
        return [userId === 'customer-1' ? [{
          id: 'notice-1',
          category: 'messages',
          eventType: 'message.received',
          title: 'New message',
          body: 'You received a new message.',
          targetType: 'conversation',
          targetId: 'conversation-1',
          targetUrl: '/conversation/conversation-1',
          readAt: null,
          createdAt: new Date().toISOString(),
        }] : []];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS total FROM notifications')) {
        return [[{ total: params[0] === 'customer-1' ? 1 : 0 }]];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS unreadCount FROM notifications')) {
        return [[{ unreadCount: params[0] === 'customer-1' ? 1 : 0 }]];
      }
      if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
      if (normalized.startsWith('SELECT id, conversation_id AS conversationId')) {
        const message = messages.get(params[0]);
        return [message ? [message] : []];
      }
      throw new Error(`Unexpected Phase 17 pool SQL: ${normalized}`);
    },
    async getConnection() {
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('SELECT c.id FROM conversations c')) {
            const [userId, type, contextId] = params;
            const id = conversations.get(`${type}:${contextId}`)?.id;
            return [id && (participants.get(id) || []).includes(userId) ? [{ id }] : []];
          }
          if (normalized.startsWith('SELECT id, sender_user_id AS first_user_id')) {
            const record = interactions.get(`enquiry:${params[0]}`);
            return [record ? [record] : []];
          }
          if (normalized.startsWith('INSERT IGNORE INTO conversations')) {
            const [id, contextType, contextId, contextTitle, createdBy] = params;
            if (!conversations.has(`${contextType}:${contextId}`)) {
              conversations.set(`${contextType}:${contextId}`, {
                id,
                context_type: contextType,
                context_id: contextId,
                context_title: contextTitle,
                created_by_user_id: createdBy,
              });
            }
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('SELECT id FROM conversations WHERE context_type')) {
            const conversation = conversations.get(`${params[0]}:${params[1]}`);
            return [conversation ? [{ id: conversation.id }] : []];
          }
          if (normalized.startsWith('INSERT IGNORE INTO conversation_participants')) {
            const [conversationId, userId] = params;
            const members = participants.get(conversationId) || [];
            if (!members.includes(userId)) members.push(userId);
            participants.set(conversationId, members);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('SELECT id FROM conversations WHERE id = ?')) {
            const conversation = [...conversations.values()].find((item) => item.id === params[0]);
            return [conversation ? [{ id: conversation.id }] : []];
          }
          if (normalized.startsWith('SELECT c.id, c.context_type, c.context_id')) {
            const [userId, conversationId] = params;
            const conversation = [...conversations.values()].find((item) => item.id === conversationId);
            const members = participants.get(conversationId) || [];
            return [conversation && members.includes(userId) ? [{
              id: conversationId,
              context_type: conversation.context_type,
              context_id: conversation.context_id,
              context_title: conversation.context_title,
            }] : []];
          }
          if (normalized.startsWith('SELECT id, request_hash FROM messages')) {
            const existing = [...messages.values()].find((message) =>
              message.conversation_id === params[0] &&
              message.sender_user_id === params[1] &&
              message.idempotency_key === params[2]
            );
            return [existing ? [{ id: existing.id, request_hash: existing.request_hash }] : []];
          }
          if (normalized.startsWith('INSERT INTO messages')) {
            const [id, conversationId, senderId, body, idempotencyKey, requestHash] = params;
            messages.set(id, {
              id,
              conversation_id: conversationId,
              sender_user_id: senderId,
              body,
              idempotency_key: idempotencyKey,
              request_hash: requestHash,
              deliveredAt: null,
              readAt: null,
              createdAt: new Date().toISOString(),
            });
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('UPDATE conversations SET last_message_at')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT user_id FROM conversation_participants')) {
            const members = participants.get(params[0]) || [];
            return [members.filter((userId) => userId !== params[1]).map((user_id) => ({ user_id }))];
          }
          if (normalized.startsWith('INSERT INTO notifications')) {
            notifications.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
          if (normalized.startsWith('INSERT IGNORE INTO notification_deliveries')) {
            notificationDeliveries.push(params);
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO notification_preferences')) {
            notificationPreferenceWrites.push({ sql: normalized, params });
            return [{ affectedRows: NOTIFICATION_CATEGORIES.length }];
          }
          throw new Error(`Unexpected Phase 17 transaction SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  return pool;
}

test('conversation creation is limited to participants in an existing interaction', async () => {
  const pool = createCommunicationPool();
  const call = createRouteCaller(pool);

  const allowed = await call('POST', '/messages/conversations', {
    auth: { userId: 'customer-1' },
    body: { contextType: 'enquiry', contextId: 'enquiry-1', customerId: 'spoofed' },
  });
  assert.equal(allowed.statusCode, 201);
  assert.equal(pool.participants.get(allowed.body.conversation.id).length, 2);

  const denied = await call('POST', '/messages/conversations', {
    auth: { userId: 'outsider' },
    body: { contextType: 'enquiry', contextId: 'enquiry-1' },
  });
  assert.equal(denied.statusCode, 404);
  assert.equal(pool.conversations.size, 1);
});

test('nonparticipants cannot read conversations and message sends are idempotent', async () => {
  const pool = createCommunicationPool();
  const call = createRouteCaller(pool);
  const created = await call('POST', '/messages/conversations', {
    auth: { userId: 'customer-1' },
    body: { contextType: 'enquiry', contextId: 'enquiry-1' },
  });
  const conversationId = created.body.conversation.id;

  const denied = await call('GET', '/messages/conversations/:id/messages', {
    auth: { userId: 'outsider' },
    params: { id: conversationId },
  });
  assert.equal(denied.statusCode, 404);

  const payload = {
    auth: { userId: 'customer-1' },
    params: { id: conversationId },
    get: (name) => name.toLowerCase() === 'idempotency-key' ? 'message-key-0001' : undefined,
    body: { body: 'Hello there.', customerId: 'spoofed' },
  };
  const sent = await call('POST', '/messages/conversations/:id/messages', payload);
  const replay = await call('POST', '/messages/conversations/:id/messages', payload);
  assert.equal(sent.statusCode, 201);
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.body.replayed, true);
  assert.equal(pool.messages.size, 1);
  assert.equal(pool.messages.values().next().value.sender_user_id, 'customer-1');
  assert.equal(pool.notifications.length, 1);
  assert.equal(pool.notifications[0][5], 'You received a new message.');
});

test('conversation list fetches latest messages separately for the current page', async () => {
  const queries = [];
  const pool = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      queries.push({ normalized, params });
      if (normalized.startsWith('SELECT c.id, c.context_type AS contextType')) {
        return [[{
          id: 'conversation-2',
          contextType: 'enquiry',
          contextId: 'enquiry-2',
          contextTitle: 'Second enquiry',
          createdAt: '2025-01-02 10:00:00',
          lastMessageAt: '2025-01-02 11:00:00',
          peerUserId: 'owner-2',
          peerName: 'Owner Two',
          unreadCount: '3',
        }]];
      }
      if (normalized.startsWith('SELECT id, conversation_id AS conversationId')) {
        assert.match(normalized, /ROW_NUMBER\(\) OVER/);
        assert.match(normalized, /WHERE conversation_id IN \(\?\)/);
        return [[{
          id: 'message-2',
          conversationId: 'conversation-2',
          body: 'Latest message',
          createdAt: '2025-01-02 11:00:00',
        }]];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS total FROM conversation_participants')) {
        return [[{ total: 2 }]];
      }
      throw new Error(`Unexpected conversation-list SQL: ${normalized}`);
    },
  };
  const response = await createRouteCaller(pool)(
    'GET',
    '/messages/conversations',
    {
      auth: { userId: 'customer-1' },
      query: { page: '2', limit: '1' },
    }
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.conversations[0].lastMessageId, 'message-2');
  assert.equal(response.body.conversations[0].lastMessagePreview, 'Latest message');
  assert.equal(response.body.conversations[0].unreadCount, 3);
  assert.deepEqual(response.body.pagination, {
    page: 2,
    limit: 1,
    total: 2,
    hasMore: false,
  });
  assert.doesNotMatch(queries[0].normalized, /LEFT JOIN messages lm/);
  assert.deepEqual(queries[1].params, ['conversation-2']);
});

test('notification lists are scoped to the authenticated user and push stays disabled until configured', async () => {
  const pool = createCommunicationPool();
  const call = createRouteCaller(pool);
  const response = await call('GET', '/notifications', {
    auth: { userId: 'customer-1' },
    query: { userId: 'outsider' },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.notifications.length, 1);
  assert.equal(response.body.notifications[0].targetUrl, '/conversation/conversation-1');

  const denied = await call('PATCH', '/notifications/preferences', {
    auth: { userId: 'customer-1' },
    body: { category: 'messages', emailEnabled: false, pushEnabled: true },
  });
  assert.equal(denied.statusCode, 409);

  const tokenResult = await call('POST', '/notifications/devices', {
    auth: { userId: 'customer-1' },
    body: { token: 'ExponentPushToken[test-token]', platform: 'android' },
  });
  assert.equal(tokenResult.statusCode, 503);
});

test('first push opt-in enables every category for the authenticated user', async () => {
  const pool = createCommunicationPool();
  const configured = {
    ...config,
    notifications: { ...config.notifications, pushEnabled: true },
  };
  const enabled = await createRouteCaller(pool, configured)(
    'PATCH',
    '/notifications/preferences/push',
    {
      auth: { userId: 'customer-1' },
      body: { enabled: true, userId: 'spoofed' },
    }
  );
  const blocked = await createRouteCaller(pool)(
    'PATCH',
    '/notifications/preferences/push',
    {
      auth: { userId: 'customer-1' },
      body: { enabled: true },
    }
  );

  assert.equal(enabled.statusCode, 200);
  assert.deepEqual(enabled.body, { updated: true, pushEnabled: true });
  assert.equal(blocked.statusCode, 409);
  assert.equal(pool.notificationPreferenceWrites.length, 1);
  const { sql, params } = pool.notificationPreferenceWrites[0];
  assert.match(sql, /ON DUPLICATE KEY UPDATE push_enabled = VALUES\(push_enabled\)/);
  assert.equal(params.length, NOTIFICATION_CATEGORIES.length * 3);
  assert.deepEqual(
    params.filter((_, index) => index % 3 === 1).sort(),
    [...NOTIFICATION_CATEGORIES].sort()
  );
  assert.ok(params.filter((_, index) => index % 3 === 0).every((userId) => userId === 'customer-1'));
  assert.ok(params.filter((_, index) => index % 3 === 2).every((value) => value === true));
});

test('push tokens are encrypted at rest and decrypt only with the application secret', () => {
  const token = 'ExponentPushToken[private-device-token]';
  const encrypted = encryptDeviceToken(token, config.jwtSecret);
  assert.notEqual(encrypted, token);
  assert.equal(decryptDeviceToken(encrypted, config.jwtSecret), token);
  assert.throws(() => decryptDeviceToken(encrypted, 'different-secret'));
});

test('notification delivery reports provider acceptance and retries temporary email failures', async () => {
  const deliveryPool = (status = 'queued') => {
    const state = { status, attemptCount: 0, lastError: null };
    return {
      state,
      async query(sql, params = []) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('UPDATE notification_deliveries') &&
            normalized.includes("SET status = 'queued'") &&
            normalized.includes("last_error = 'delivery_recovered'")) return [{ affectedRows: 0 }];
        if (normalized.startsWith('UPDATE notification_deliveries') &&
            normalized.includes("SET status = 'accepted_by_provider'") &&
            normalized.includes("last_error = 'receipt_recovered'")) return [{ affectedRows: 0 }];
        if (normalized.startsWith('SELECT id FROM notification_deliveries')) {
          return [state.status === 'queued' ? [{ id: 'delivery-1' }] : []];
        }
        if (normalized.startsWith('UPDATE notification_deliveries') &&
            normalized.includes("SET status = 'sending'")) {
          if (state.status !== 'queued') return [{ affectedRows: 0 }];
          state.status = 'sending';
          state.attemptCount += 1;
          return [{ affectedRows: 1 }];
        }
        if (normalized.startsWith('SELECT d.id, d.channel')) {
          return [[{
            id: 'delivery-1',
            channel: 'email',
            attempt_count: state.attemptCount,
            title: 'New message',
            body: 'You received a new message.',
            target_url: '/messages',
            email: 'member@example.test',
          }]];
        }
        if (normalized.startsWith('UPDATE notification_deliveries') &&
            normalized.includes("SET status = 'accepted_by_provider'")) {
          state.status = 'accepted_by_provider';
          return [{ affectedRows: 1 }];
        }
        if (normalized.startsWith('UPDATE notification_deliveries') &&
            normalized.includes("SET status = 'queued'")) {
          state.status = 'queued';
          state.lastError = params[1];
          return [{ affectedRows: 1 }];
        }
        if (normalized.startsWith('UPDATE notification_deliveries') &&
            normalized.includes("SET status = 'failed'")) {
          state.status = 'failed';
          state.lastError = params[0];
          return [{ affectedRows: 1 }];
        }
        if (normalized.startsWith('SELECT id, device_token_id, provider_ticket_id')) return [[]];
        throw new Error(`Unexpected notification worker SQL: ${normalized}`);
      },
    };
  };

  const successful = deliveryPool();
  const submitted = [];
  const processed = await processNotificationDeliveries(successful, {
    sendNotificationEmail: async (message) => submitted.push(message),
    pushConfig: { pushEnabled: false },
  });
  assert.equal(processed, 1);
  assert.equal(successful.state.status, 'accepted_by_provider');
  assert.equal(submitted[0].to, 'member@example.test');

  const retrying = deliveryPool();
  const failed = await processNotificationDeliveries(retrying, {
    sendNotificationEmail: async () => { throw new Error('smtp_temporarily_unavailable'); },
    pushConfig: { pushEnabled: false },
  });
  assert.equal(failed, 0);
  assert.equal(retrying.state.status, 'queued');
  assert.equal(retrying.state.lastError, 'smtp_temporarily_unavailable');
});

test('notification delivery surfaces database failures after provider acceptance', async () => {
  const pool = {
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes("last_error = 'delivery_recovered'") ||
          normalized.includes("last_error = 'receipt_recovered'")) {
        return [{ affectedRows: 0 }];
      }
      if (normalized.startsWith('SELECT id FROM notification_deliveries')) {
        return [[{ id: 'delivery-1' }]];
      }
      if (normalized.includes("SET status = 'sending'")) return [{ affectedRows: 1 }];
      if (normalized.startsWith('SELECT d.id, d.channel')) {
        return [[{
          id: 'delivery-1',
          channel: 'email',
          attempt_count: 1,
          email: 'user@example.test',
          title: 'Update',
          body: 'A new update is available.',
        }]];
      }
      if (normalized.includes("SET status = 'accepted_by_provider'")) {
        throw new Error('database write failed');
      }
      if (normalized.startsWith('SELECT id, device_token_id, provider_ticket_id')) return [[]];
      return [{ affectedRows: 0 }];
    },
  };

  await assert.rejects(
    processNotificationDeliveries(pool, {
      sendNotificationEmail: async () => {},
      pushConfig: { pushEnabled: false },
    }),
    /database write failed/
  );
});

test('push delivery decrypts the saved token with the configured encryption key', async () => {
  const expectedToken = 'ExponentPushToken[test-device]';
  const state = { status: 'queued' };
  const pool = {
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes("last_error = 'delivery_recovered'") ||
          normalized.includes("last_error = 'receipt_recovered'")) {
        return [{ affectedRows: 0 }];
      }
      if (normalized.startsWith('SELECT id FROM notification_deliveries')) {
        return [[{ id: 'delivery-1' }]];
      }
      if (normalized.includes("SET status = 'sending'")) {
        state.status = 'sending';
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('SELECT d.id, d.channel')) {
        return [[{
          id: 'delivery-1',
          channel: 'push',
          attempt_count: 1,
          device_token_id: 'device-1',
          token_value: encryptDeviceToken(expectedToken, config.jwtSecret),
          title: 'Update',
          body: 'A new update is available.',
          target_url: '/notifications',
        }]];
      }
      if (normalized.includes("SET status = 'accepted_by_provider'")) {
        state.status = 'accepted_by_provider';
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('SELECT id, device_token_id, provider_ticket_id')) return [[]];
      return [{ affectedRows: 0 }];
    },
  };
  const requests = [];
  const processed = await processNotificationDeliveries(pool, {
    pushConfig: {
      pushEnabled: true,
      tokenEncryptionKey: config.jwtSecret,
      expoAccessToken: 'test-access-token',
    },
    fetcher: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, json: async () => ({ data: { status: 'ok', id: 'ticket-1' } }) };
    },
  });

  assert.equal(processed, 1);
  assert.equal(state.status, 'accepted_by_provider');
  assert.equal(requests.length, 1);
  assert.equal(JSON.parse(requests[0].options.body).to, expectedToken);
});

test('push receipt handling surfaces database failures', async () => {
  const pool = {
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes("last_error = 'delivery_recovered'") ||
          normalized.includes("last_error = 'receipt_recovered'")) {
        return [{ affectedRows: 0 }];
      }
      if (normalized.startsWith('SELECT id FROM notification_deliveries')) return [[]];
      if (normalized.startsWith('SELECT id, device_token_id, provider_ticket_id')) {
        return [[{
          id: 'delivery-1',
          device_token_id: 'device-1',
          provider_ticket_id: 'ticket-1',
        }]];
      }
      if (normalized.includes("SET status = 'checking_receipt'")) return [{ affectedRows: 1 }];
      if (normalized.includes("SET status = 'accepted_by_platform'")) {
        throw new Error('receipt database write failed');
      }
      return [{ affectedRows: 0 }];
    },
  };

  await assert.rejects(
    processNotificationDeliveries(pool, {
      pushConfig: { pushEnabled: true, expoAccessToken: 'test-access-token' },
      fetcher: async () => ({
        ok: true,
        json: async () => ({ data: { 'ticket-1': { status: 'ok' } } }),
      }),
    }),
    /receipt database write failed/
  );
});

test('message polling exposes another page when more than one batch arrived', async () => {
  const cursorDate = new Date('2026-03-01T10:00:00.000Z');
  const nextMessages = Array.from({ length: 51 }, (_, index) => ({
    id: `message-${String(index).padStart(3, '0')}`,
    senderUserId: 'peer-1',
    body: `Message ${index}`,
    deliveredAt: null,
    readAt: null,
    createdAt: new Date(cursorDate.getTime() + (index + 1) * 1000),
  }));
  let requestedLimit;
  const pool = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT c.id, c.context_type, c.context_id')) {
        return [[{
          id: 'conversation-1',
          context_type: 'enquiry',
          context_id: 'enquiry-1',
          context_title: 'Enquiry',
        }]];
      }
      if (normalized.startsWith('SELECT created_at AS createdAt FROM messages')) {
        return [[{ createdAt: cursorDate }]];
      }
      if (normalized.includes('AND (created_at > ? OR (created_at = ? AND id > ?))')) {
        requestedLimit = params[4];
        return [nextMessages];
      }
      if (normalized.startsWith('SELECT id, message_id AS messageId')) return [[]];
      if (normalized.startsWith('UPDATE messages SET delivered_at')) return [{ affectedRows: 50 }];
      throw new Error(`Unexpected message pagination SQL: ${normalized}`);
    },
  };
  const response = await createRouteCaller(pool)(
    'GET',
    '/messages/conversations/:id/messages',
    {
      auth: { userId: 'customer-1' },
      params: { id: 'conversation-1' },
      query: { afterId: 'message-cursor', limit: '50' },
    }
  );

  assert.equal(requestedLimit, 51);
  assert.equal(response.body.messages.length, 50);
  assert.equal(response.body.pagination.hasMore, true);
});

test('read cursor does not mark later messages in the same timestamp as read', async () => {
  const cursorDate = new Date('2026-03-01T10:00:00.000Z');
  let updateSql;
  let updateParams;
  const pool = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT c.id, c.context_type, c.context_id')) {
        return [[{
          id: 'conversation-1',
          context_type: 'enquiry',
          context_id: 'enquiry-1',
          context_title: 'Enquiry',
        }]];
      }
      if (normalized.startsWith('SELECT id, created_at AS createdAt FROM messages')) {
        return [[{ id: 'message-cursor', createdAt: cursorDate }]];
      }
      if (normalized.startsWith('UPDATE messages SET read_at')) {
        updateSql = normalized;
        updateParams = params;
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('UPDATE conversation_participants')) return [{ affectedRows: 1 }];
      throw new Error(`Unexpected read cursor SQL: ${normalized}`);
    },
  };
  const response = await createRouteCaller(pool)(
    'POST',
    '/messages/conversations/:id/read',
    {
      auth: { userId: 'customer-1' },
      params: { id: 'conversation-1' },
      body: { messageId: 'message-cursor' },
    }
  );

  assert.equal(response.body.updated, 1);
  assert.match(updateSql, /created_at < \? OR \(created_at = \? AND id <= \?\)/);
  assert.equal(updateParams[updateParams.length - 1], 'message-cursor');
});

test('message attachment URLs are not looked up for nonparticipants', async () => {
  let attachmentLookups = 0;
  const pool = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT c.id, c.context_type, c.context_id')) {
        return [params[0] === 'customer-1' ? [{
          id: 'conversation-1',
          context_type: 'enquiry',
          context_id: 'enquiry-1',
          context_title: 'Enquiry',
        }] : []];
      }
      if (normalized.startsWith('SELECT ma.object_key AS objectKey')) {
        attachmentLookups += 1;
        return [[{ objectKey: 'private/customer/file.pdf' }]];
      }
      throw new Error(`Unexpected attachment authorization SQL: ${normalized}`);
    },
  };
  const response = await createRouteCaller(pool)(
    'GET',
    '/messages/conversations/:id/attachments/:attachmentId/url',
    {
      auth: { userId: 'outsider' },
      params: { id: 'conversation-1', attachmentId: 'attachment-1' },
    }
  );

  assert.equal(response.statusCode, 404);
  assert.equal(attachmentLookups, 0);
});

test('marking an already-unread notification unread is idempotent and remains user-scoped', async () => {
  const pool = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('UPDATE notifications SET read_at = NULL')) {
        return [{ affectedRows: 0 }];
      }
      if (normalized.startsWith('SELECT id FROM notifications WHERE id = ? AND user_id = ?')) {
        return [params[0] === 'notice-1' && params[1] === 'customer-1'
          ? [{ id: 'notice-1' }]
          : []];
      }
      throw new Error(`Unexpected notification update SQL: ${normalized}`);
    },
  };
  const call = createRouteCaller(pool);

  const repeated = await call('PATCH', '/notifications/:id', {
    auth: { userId: 'customer-1' },
    params: { id: 'notice-1' },
    body: { action: 'mark_unread' },
  });
  const privateToOtherUser = await call('PATCH', '/notifications/:id', {
    auth: { userId: 'outsider' },
    params: { id: 'notice-1' },
    body: { action: 'mark_unread' },
  });

  assert.equal(repeated.statusCode, 200);
  assert.equal(repeated.body.isRead, false);
  assert.equal(privateToOtherUser.statusCode, 404);
});
