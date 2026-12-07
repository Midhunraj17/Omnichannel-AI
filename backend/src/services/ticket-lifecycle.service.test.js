import test from 'node:test';
import assert from 'node:assert/strict';

import { pool } from '../config/database.js';

import {
    listTickets,
    getTicketDetails,
    updateTicketStatus,
    addTicketComment,
    getTicketComments
} from './ticket-lifecycle.service.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const ticketId = '33333333-3333-4333-8333-333333333333';

const context = {
    organizationId,
    memberId,
    role: 'owner'
};

const makeTicket = (overrides = {}) => ({
    id: ticketId,
    organization_id: organizationId,
    assigned_agent_id: null,
    status: 'open',
    priority: 'high',
    subject: 'Test ticket',
    description: 'Test description',
    created_at: new Date('2026-12-01T10:00:00Z'),
    updated_at: new Date('2026-12-01T10:00:00Z'),
    resolved_at: null,
    closed_at: null,
    ...overrides
});

const makeMock = (options = {}) => {
    let ticket = makeTicket(options.ticket);
    const calls = [];
    let releases = 0;

    const comments = [{
        id: '44444444-4444-4444-8444-444444444444',
        ticket_id: ticketId,
        author_member_id: memberId,
        author_type: 'agent',
        body: 'Test comment'
    }];

    const history = [{
        id: '55555555-5555-4555-8555-555555555555',
        ticket_id: ticketId,
        previous_status: 'open',
        new_status: 'in_progress'
    }];

    const authorizedResult = () => {
        if (options.unauthorized) {
            return { rows: [], rowCount: 0 };
        }

        return {
            rows: [ticket],
            rowCount: 1
        };
    };

    const execute = async (sql, params = [], source = 'pool') => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        calls.push({ sql: normalized, params, source });

        if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(normalized)) {
            return { rows: [], rowCount: 0 };
        }

        if (/SELECT t\.\*/i.test(normalized) && /LIMIT 1/i.test(normalized)) {
            return authorizedResult();
        }

        if (/COUNT\(\*\)/i.test(normalized)) {
            return {
                rows: [{ total: 1 }],
                rowCount: 1
            };
        }

        if (/FROM public\.ticket_status_history/i.test(normalized)) {
            return {
                rows: history,
                rowCount: history.length
            };
        }

        if (/FROM public\.ticket_comments/i.test(normalized)) {
            return {
                rows: comments,
                rowCount: comments.length
            };
        }

        if (
            /SELECT t\.\*/i.test(normalized) &&
            /ORDER BY/i.test(normalized)
        ) {
            return {
                rows: [ticket],
                rowCount: 1
            };
        }

        if (
            /UPDATE public\.tickets/i.test(normalized) &&
            /SET\s+status\s*=/i.test(normalized)
        ) {
            ticket = {
                ...ticket,
                status: params[0],
                updated_at: new Date()
            };

            if (params[0] === 'resolved') {
                ticket.resolved_at = new Date();
            }

            if (params[0] === 'closed') {
                ticket.closed_at = new Date();
            }

            if (params[0] === 'open') {
                ticket.resolved_at = null;
                ticket.closed_at = null;
            }

            return {
                rows: [ticket],
                rowCount: 1
            };
        }

        if (/INSERT INTO public\.ticket_status_history/i.test(normalized)) {
            return { rows: [], rowCount: 1 };
        }

        if (/INSERT INTO public\.ticket_comments/i.test(normalized)) {
            const comment = {
                id: '66666666-6666-4666-8666-666666666666',
                ticket_id: params[0],
                author_member_id: params[1],
                author_type: 'agent',
                body: params[2]
            };

            comments.push(comment);

            return {
                rows: [comment],
                rowCount: 1
            };
        }

        if (
            /UPDATE public\.tickets/i.test(normalized) &&
            /SET updated_at = NOW\(\)/i.test(normalized)
        ) {
            return { rows: [], rowCount: 1 };
        }

        throw new Error(`Unexpected SQL in test mock: ${normalized}`);
    };

    return {
        calls,
        getTicket: () => ticket,
        getReleases: () => releases,

        async query(sql, params) {
            return execute(sql, params, 'pool');
        },

        async connect() {
            return {
                async query(sql, params) {
                    return execute(sql, params, 'client');
                },

                release() {
                    releases += 1;
                }
            };
        }
    };
};

const withMock = async (options, callback) => {
    const mock = makeMock(options);

    const originalQuery = pool.query;
    const originalConnect = pool.connect;

    pool.query = mock.query.bind(mock);
    pool.connect = mock.connect.bind(mock);

    try {
        await callback(mock);
    } finally {
        pool.query = originalQuery;
        pool.connect = originalConnect;
    }
};

// =====================================================
// 1. LIST TICKETS
// =====================================================

test('listTickets returns tickets and pagination', async () => {
    await withMock({}, async (mock) => {
        const result = await listTickets(context);

        assert.equal(result.tickets.length, 1);
        assert.equal(result.tickets[0].id, ticketId);
        assert.deepEqual(result.pagination, {
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1
        });

        assert.equal(mock.calls.length, 2);
    });
});

test('listTickets applies status and priority filters', async () => {
    await withMock({}, async (mock) => {
        const result = await listTickets({
            ...context,
            status: 'open',
            priority: 'high'
        });

        assert.equal(result.tickets.length, 1);

        const countCall = mock.calls[0];

        assert.ok(countCall.sql.includes('t.status ='));
        assert.ok(countCall.sql.includes('t.priority ='));
        assert.ok(countCall.params.includes('open'));
        assert.ok(countCall.params.includes('high'));
    });
});

test('listTickets normalizes pagination boundaries', async () => {
    await withMock({}, async () => {
        const result = await listTickets({
            ...context,
            page: -5,
            limit: 500
        });

        assert.equal(result.pagination.page, 1);
        assert.equal(result.pagination.limit, 100);
    });
});

test('listTickets rejects invalid status', async () => {
    await withMock({}, async () => {
        await assert.rejects(
            listTickets({
                ...context,
                status: 'invalid'
            }),
            { statusCode: 400 }
        );
    });
});

test('listTickets rejects invalid priority', async () => {
    await withMock({}, async () => {
        await assert.rejects(
            listTickets({
                ...context,
                priority: 'critical'
            }),
            { statusCode: 400 }
        );
    });
});

// =====================================================
// 2. GET TICKET DETAILS
// =====================================================

test('getTicketDetails returns ticket, comments and history', async () => {
    await withMock({}, async (mock) => {
        const result = await getTicketDetails({
            ...context,
            ticketId
        });

        assert.equal(result.ticket.id, ticketId);
        assert.equal(result.comments.length, 1);
        assert.equal(result.statusHistory.length, 1);
        assert.equal(mock.calls.length, 3);
    });
});

test('getTicketDetails rejects malformed ticket ID', async () => {
    await withMock({}, async () => {
        await assert.rejects(
            getTicketDetails({
                ...context,
                ticketId: 'invalid-id'
            }),
            { statusCode: 400 }
        );
    });
});

test('getTicketDetails denies unauthorized ticket access', async () => {
    await withMock({ unauthorized: true }, async () => {
        await assert.rejects(
            getTicketDetails({
                ...context,
                ticketId
            }),
            { statusCode: 404 }
        );
    });
});

// =====================================================
// 3. UPDATE TICKET STATUS
// =====================================================

test('updateTicketStatus updates status and records history', async () => {
    await withMock({}, async (mock) => {
        const result = await updateTicketStatus({
            ...context,
            ticketId,
            newStatus: 'in_progress',
            note: 'Agent started working'
        });

        assert.equal(result.changed, true);
        assert.equal(result.previousStatus, 'open');
        assert.equal(result.ticket.status, 'in_progress');

        const sql = mock.calls.map(call => call.sql).join(' ');

        assert.ok(sql.includes('BEGIN'));
        assert.ok(sql.includes('INSERT INTO public.ticket_status_history'));
        assert.ok(sql.includes('COMMIT'));

        assert.equal(mock.getReleases(), 1);
    });
});

test('updateTicketStatus returns unchanged for identical status', async () => {
    await withMock({}, async (mock) => {
        const result = await updateTicketStatus({
            ...context,
            ticketId,
            newStatus: 'open'
        });

        assert.equal(result.changed, false);
        assert.equal(result.ticket.status, 'open');

        assert.equal(
            mock.calls.some(call =>
                call.sql.includes('INSERT INTO public.ticket_status_history')
            ),
            false
        );

        assert.equal(mock.getReleases(), 1);
    });
});

test('updateTicketStatus rejects invalid status', async () => {
    await withMock({}, async (mock) => {
        await assert.rejects(
            updateTicketStatus({
                ...context,
                ticketId,
                newStatus: 'invalid'
            }),
            { statusCode: 400 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

test('updateTicketStatus rejects invalid status transition', async () => {
    await withMock({
        ticket: { status: 'closed' }
    }, async (mock) => {
        await assert.rejects(
            updateTicketStatus({
                ...context,
                ticketId,
                newStatus: 'in_progress'
            }),
            { statusCode: 409 }
        );

        assert.ok(
            mock.calls.some(call => call.sql === 'ROLLBACK')
        );

        assert.equal(mock.getReleases(), 1);
    });
});

test('updateTicketStatus rejects oversized notes', async () => {
    await withMock({}, async (mock) => {
        await assert.rejects(
            updateTicketStatus({
                ...context,
                ticketId,
                newStatus: 'in_progress',
                note: 'x'.repeat(2001)
            }),
            { statusCode: 400 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

// =====================================================
// 4. ADD TICKET COMMENT
// =====================================================

test('addTicketComment inserts and returns a comment', async () => {
    await withMock({}, async (mock) => {
        const result = await addTicketComment({
            ...context,
            ticketId,
            body: '  A new agent comment  '
        });

        assert.equal(result.body, 'A new agent comment');
        assert.equal(result.author_type, 'agent');

        const sql = mock.calls.map(call => call.sql).join(' ');

        assert.ok(sql.includes('INSERT INTO public.ticket_comments'));
        assert.ok(sql.includes('COMMIT'));

        assert.equal(mock.getReleases(), 1);
    });
});

test('addTicketComment rejects empty content', async () => {
    await withMock({}, async (mock) => {
        await assert.rejects(
            addTicketComment({
                ...context,
                ticketId,
                body: '   '
            }),
            { statusCode: 400 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

test('addTicketComment rejects comments on closed tickets', async () => {
    await withMock({
        ticket: { status: 'closed' }
    }, async (mock) => {
        await assert.rejects(
            addTicketComment({
                ...context,
                ticketId,
                body: 'This should fail'
            }),
            { statusCode: 409 }
        );

        assert.ok(
            mock.calls.some(call => call.sql === 'ROLLBACK')
        );

        assert.equal(mock.getReleases(), 1);
    });
});

// =====================================================
// 5. GET TICKET COMMENTS
// =====================================================

test('getTicketComments returns comments after authorization', async () => {
    await withMock({}, async (mock) => {
        const result = await getTicketComments({
            ...context,
            ticketId
        });

        assert.equal(result.length, 1);
        assert.equal(result[0].body, 'Test comment');
        assert.equal(mock.calls.length, 2);
    });
});

test('getTicketComments denies unauthorized access', async () => {
    await withMock({ unauthorized: true }, async () => {
        await assert.rejects(
            getTicketComments({
                ...context,
                ticketId
            }),
            { statusCode: 404 }
        );
    });
});

// =====================================================
// AUTHORIZATION CONTEXT
// =====================================================

test('ticket lifecycle rejects invalid organization context', async () => {
    await withMock({}, async () => {
        await assert.rejects(
            listTickets({
                ...context,
                organizationId: 'invalid'
            }),
            { statusCode: 403 }
        );
    });
});

test('ticket lifecycle rejects unsupported roles', async () => {
    await withMock({}, async () => {
        await assert.rejects(
            listTickets({
                ...context,
                role: 'customer'
            }),
            { statusCode: 403 }
        );
    });
});
