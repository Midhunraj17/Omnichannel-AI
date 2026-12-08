const IS_NODE = (
    typeof process !== 'undefined' &&
    Boolean(process.versions?.node)
);

const API_BASE = (
    import.meta.env?.VITE_API_BASE_URL ||
    (IS_NODE ? 'http://localhost:5000/api' : '')
).replace(/\/$/, '');

let activeOrganizationId = null;

export class ApiError extends Error {
    constructor(message, status, payload) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.payload = payload;
    }
}

export function setActiveOrganization(organizationId) {
    activeOrganizationId = organizationId || null;
}

export function getActiveOrganization() {
    return activeOrganizationId;
}

export async function apiRequest(
    path,
    {
        token,
        method = 'GET',
        body,
        query,
        organizationId = activeOrganizationId,
        requireOrganization = true
    } = {}
) {
    if (!API_BASE) {
        throw new Error('VITE_API_BASE_URL is not configured.');
    }

    if (!token) {
        throw new Error('Your session has expired. Please sign in again.');
    }

    if (requireOrganization && !organizationId) {
        throw new Error('Select an organization before continuing.');
    }

    const url = new URL(
        `${API_BASE}${path}`,
        typeof window !== 'undefined'
            ? window.location.origin
            : 'http://localhost'
    );

    if (query) {
        Object.entries(query).forEach(([key, value]) => {
            if (
                value !== undefined &&
                value !== null &&
                value !== ''
            ) {
                url.searchParams.set(key, String(value));
            }
        });
    }

    const headers = {
        Authorization: `Bearer ${token}`
    };

    if (requireOrganization) {
        headers['X-Organization-Id'] = organizationId;
    }

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(url, {
        method,
        headers,
        ...(body !== undefined
            ? { body: JSON.stringify(body) }
            : {})
    });

    const payload = await response.json().catch(() => ({}));

    if (!response.ok || payload.success === false) {
        throw new ApiError(
            payload.message ||
            payload.error ||
            `Request failed (${response.status})`,
            response.status,
            payload
        );
    }

    return payload.data ?? payload;
}

export const api = {
    organizations: (token) =>
        apiRequest('/auth/organizations', {
            token,
            requireOrganization: false
        }),

    context: (token, organizationId) =>
        apiRequest('/auth/context', {
            token,
            organizationId
        }),

    queue: (token, query = {}) =>
        apiRequest('/tickets/dashboard/queue', {
            token,
            query
        }),

    overview: (token) =>
        apiRequest('/tickets/dashboard/overview', {
            token
        }),

    workload: (token, memberId) =>
        apiRequest('/tickets/dashboard/workload', {
            token,
            query: memberId
                ? { member_id: memberId }
                : {}
        }),

    tickets: (token, query = {}) =>
        apiRequest('/tickets', {
            token,
            query
        }),

    ticket: (token, id) =>
        apiRequest(`/tickets/${encodeURIComponent(id)}`, {
            token
        }),

    conversation: (token, id, limit = 100) =>
        apiRequest(
            `/tickets/${encodeURIComponent(id)}/conversation`,
            {
                token,
                query: { limit }
            }
        ),

    comments: (token, id) =>
        apiRequest(
            `/tickets/${encodeURIComponent(id)}/comments`,
            { token }
        ),

    addComment: (token, id, body) =>
        apiRequest(
            `/tickets/${encodeURIComponent(id)}/comments`,
            {
                token,
                method: 'POST',
                body: { body }
            }
        ),

    updateStatus: (token, id, status, note) =>
        apiRequest(
            `/tickets/${encodeURIComponent(id)}/status`,
            {
                token,
                method: 'PATCH',
                body: { status, note }
            }
        ),

    // Phase 8.7: Assignment management

    assignableAgents: (token) =>
        apiRequest('/tickets/management/agents', {
            token
        }),

    assignTicket: (token, ticketId, agentId, reason = null) =>
        apiRequest(
            `/tickets/${encodeURIComponent(ticketId)}/assignment`,
            {
                token,
                method: 'PATCH',
                body: {
                    agentId: agentId || null,
                    reason
                }
            }
        ),

    // Phase 8.7: Priority management

    updatePriority: (token, ticketId, priority, reason = null) =>
        apiRequest(
            `/tickets/${encodeURIComponent(ticketId)}/priority`,
            {
                token,
                method: 'PATCH',
                body: {
                    priority,
                    reason
                }
            }
        ),

    // Phase 8.7: Assignment and priority audit

    managementHistory: (token, ticketId) =>
        apiRequest(
            `/tickets/${encodeURIComponent(ticketId)}/management-history`,
            {
                token
            }
        ),

    notifications: (token, query = {}) =>
        apiRequest('/tickets/notifications', {
            token,
            query
        }),

    unreadCount: (token) =>
        apiRequest('/tickets/notifications/unread-count', {
            token
        }),

    markRead: (token, id) =>
        apiRequest(
            `/tickets/notifications/${encodeURIComponent(id)}/read`,
            {
                token,
                method: 'PATCH'
            }
        ),

    markAllRead: (token) =>
        apiRequest('/tickets/notifications/read-all', {
            token,
            method: 'PATCH'
        })
};