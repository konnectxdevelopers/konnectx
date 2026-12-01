import { apiRequest } from '../api/apiClient';

function authHeaders(session) {
  if (!session?.token) throw new Error('Sign in to use messaging and notifications.');
  return { Authorization: `Bearer ${session.token}` };
}

function queryString(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  });
  const value = query.toString();
  return value ? `?${value}` : '';
}

function jsonBody(value) {
  return JSON.stringify(value);
}

export async function createConversationRequest(session, contextType, contextId) {
  return apiRequest('/api/v1/messages/conversations', {
    method: 'POST',
    headers: authHeaders(session),
    body: jsonBody({ contextType, contextId }),
  });
}

export async function getConversationsRequest(session, params = {}) {
  return apiRequest(`/api/v1/messages/conversations${queryString(params)}`, {
    headers: authHeaders(session),
  });
}

export async function getMessagesRequest(session, conversationId, params = {}) {
  return apiRequest(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/messages${queryString(params)}`,
    { headers: authHeaders(session) }
  );
}

export async function sendMessageRequest(session, conversationId, payload, idempotencyKey) {
  return apiRequest(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(session),
        'Idempotency-Key': idempotencyKey,
      },
      body: jsonBody(payload),
    }
  );
}

export async function markConversationReadRequest(session, conversationId, messageId) {
  return apiRequest(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/read`,
    {
      method: 'POST',
      headers: authHeaders(session),
      body: jsonBody(messageId ? { messageId } : {}),
    }
  );
}

export async function getMessageAttachmentUrlRequest(session, conversationId, attachmentId) {
  return apiRequest(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/attachments/${encodeURIComponent(attachmentId)}/url`,
    { headers: authHeaders(session) }
  );
}

export async function getNotificationsRequest(session, params = {}) {
  return apiRequest(`/api/v1/notifications${queryString(params)}`, {
    headers: authHeaders(session),
  });
}

export async function updateNotificationRequest(session, notificationId, action) {
  return apiRequest(`/api/v1/notifications/${encodeURIComponent(notificationId)}`, {
    method: 'PATCH',
    headers: authHeaders(session),
    body: jsonBody({ action }),
  });
}

export async function markAllNotificationsReadRequest(session) {
  return apiRequest('/api/v1/notifications/read-all', {
    method: 'POST',
    headers: authHeaders(session),
    body: jsonBody({}),
  });
}

export async function getNotificationPreferencesRequest(session) {
  return apiRequest('/api/v1/notifications/preferences', { headers: authHeaders(session) });
}

export async function updateNotificationPreferenceRequest(session, preference) {
  return apiRequest('/api/v1/notifications/preferences', {
    method: 'PATCH',
    headers: authHeaders(session),
    body: jsonBody(preference),
  });
}

export async function updateAllPushPreferencesRequest(session, enabled) {
  return apiRequest('/api/v1/notifications/preferences/push', {
    method: 'PATCH',
    headers: authHeaders(session),
    body: jsonBody({ enabled }),
  });
}

export async function getNotificationDevicesRequest(session) {
  return apiRequest('/api/v1/notifications/devices', { headers: authHeaders(session) });
}

export async function registerNotificationDeviceRequest(session, token, platform) {
  return apiRequest('/api/v1/notifications/devices', {
    method: 'POST',
    headers: authHeaders(session),
    body: jsonBody({ token, platform }),
  });
}

export async function removeNotificationDeviceRequest(session, deviceId) {
  return apiRequest(`/api/v1/notifications/devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
    headers: authHeaders(session),
  });
}
