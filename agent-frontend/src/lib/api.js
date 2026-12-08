const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const ORGANIZATION_ID = import.meta.env.VITE_ORGANIZATION_ID || '';

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export async function apiRequest(path, { token, method = 'GET', body, query } = {}) {
  if (!API_BASE) throw new Error('VITE_API_BASE_URL is not configured.');
  if (!token) throw new Error('Your session has expired. Please sign in again.');
  if (!ORGANIZATION_ID || ORGANIZATION_ID.includes('YOUR_')) {
    throw new Error('VITE_ORGANIZATION_ID is not configured.');
  }

  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  if (query) Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  });

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Organization-Id': ORGANIZATION_ID,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    throw new ApiError(payload.message || payload.error || `Request failed (${response.status})`, response.status, payload);
  }
  return payload.data ?? payload;
}

export const api = {
  context: (token) => apiRequest('/auth/context', { token }),
  queue: (token, query = {}) => apiRequest('/tickets/dashboard/queue', { token, query }),
  overview: (token) => apiRequest('/tickets/dashboard/overview', { token }),
  workload: (token, memberId) => apiRequest('/tickets/dashboard/workload', { token, query: memberId ? { member_id: memberId } : {} }),
  tickets: (token, query = {}) => apiRequest('/tickets', { token, query }),
  ticket: (token, id) => apiRequest(`/tickets/${encodeURIComponent(id)}`, { token }),
  conversation: (token, id, limit = 100) => apiRequest(`/tickets/${encodeURIComponent(id)}/conversation`, { token, query: { limit } }),
  comments: (token, id) => apiRequest(`/tickets/${encodeURIComponent(id)}/comments`, { token }),
  addComment: (token, id, body) => apiRequest(`/tickets/${encodeURIComponent(id)}/comments`, { token, method: 'POST', body: { body } }),
  updateStatus: (token, id, status, note) => apiRequest(`/tickets/${encodeURIComponent(id)}/status`, { token, method: 'PATCH', body: { status, note } }),
  notifications: (token, query = {}) => apiRequest('/tickets/notifications', { token, query }),
  unreadCount: (token) => apiRequest('/tickets/notifications/unread-count', { token }),
  markRead: (token, id) => apiRequest(`/tickets/notifications/${encodeURIComponent(id)}/read`, { token, method: 'PATCH' }),
  markAllRead: (token) => apiRequest('/tickets/notifications/read-all', { token, method: 'PATCH' })
};
