import test from 'node:test';
import assert from 'node:assert/strict';

import { pool } from '../config/database.js';

import {
    getAgentQueue,
    getAgentWorkload,
    getOrganizationDashboard
} from './ticket-dashboard.service.js';

const organizationId =
    '11111111-1111-4111-8111-111111111111';

const memberId =
    '22222222-2222-4222-8222-222222222222';

const agentId =
    '33333333-3333-4333-8333-333333333333';

const targetMemberId =
    '44444444-4444-4444-8444-444444444444';

const context = {
    organizationId,
    memberId,
    role: 'owner'
};

const agent = {
    id: agentId,
    organization_member_id: memberId,
    skills: ['technical'],
    max_active_tickets: 10,
    availability_status: 'available'
};

// =====================================================
// DATABASE MOCK
// =====================================================

const makeMock = () => {
    const calls = [];

    const query = async (sql, params = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        calls.push({
            sql: normalized,
            params
        });

        // 1. Agent queue count query
        // Exact alias match prevents matching total_tickets
        // or total_assigned_tickets.
        if (
            /COUNT\(\*\)::INTEGER AS total\b/i.test(normalized)
        ) {
            return {
                rows: [{ total: 1 }],
                rowCount: 1
            };
        }

        // 2. Agent queue ticket query
        if (/customer_identifier/i.test(normalized)) {
            return {
                rows: [{
                    id: '55555555-5555-4555-8555-555555555555',
                    priority: 'high'
                }],
                rowCount: 1
            };
        }

        // 3. Agent profile resolution
        if (
            /SELECT sa\.id,/i.test(normalized) &&
            /FROM public\.support_agents sa/i.test(normalized) &&
            /INNER JOIN public\.organization_members om/i.test(normalized)
        ) {
            return {
                rows: [agent],
                rowCount: 1
            };
        }

        // 4. Organization ticket summary
        if (/AS total_tickets\b/i.test(normalized)) {
            return {
                rows: [{
                    total_tickets: 20,
                    open_tickets: 3,
                    in_progress_tickets: 5,
                    pending_tickets: 2,
                    resolved_tickets: 6,
                    closed_tickets: 4,
                    active_urgent_tickets: 1
                }],
                rowCount: 1
            };
        }

        // 5. Agent workload metrics
        if (/AS total_assigned_tickets\b/i.test(normalized)) {
            return {
                rows: [{
                    open_tickets: 2,
                    in_progress_tickets: 3,
                    pending_tickets: 1,
                    resolved_tickets: 4,
                    closed_tickets: 5,
                    urgent_tickets: 1,
                    high_priority_tickets: 2,
                    active_tickets: 6,
                    total_assigned_tickets: 15
                }],
                rowCount: 1
            };
        }

        // 6. Organization agent summary
        if (/AS agent_id\b/i.test(normalized)) {
            return {
                rows: [{
                    agent_id: agentId,
                    member_id: memberId,
                    active_tickets: 6,
                    resolved_tickets: 4,
                    closed_tickets: 5
                }],
                rowCount: 1
            };
        }

        throw new Error(`Unexpected SQL: ${normalized}`);
    };

    return {
        calls,
        query
    };
};

// =====================================================
// MOCK EXECUTION HELPER
// =====================================================

const withMock = async (callback) => {
    const mock = makeMock();
    const originalQuery = pool.query;

    pool.query = mock.query;

    try {
        await callback(mock);
    } finally {
        pool.query = originalQuery;
    }
};

// =====================================================
// AGENT QUEUE TESTS
// =====================================================

test('getAgentQueue returns paginated tickets', async () => {
    await withMock(async (mock) => {
        const result = await getAgentQueue(context);

        assert.equal(result.tickets.length, 1);

        assert.deepEqual(result.pagination, {
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1
        });

        assert.equal(mock.calls.length, 2);
    });
});

test('getAgentQueue applies status and priority filters', async () => {
    await withMock(async (mock) => {
        await getAgentQueue({
            ...context,
            status: 'open',
            priority: 'high'
        });

        assert.ok(
            mock.calls[0].sql.includes('t.status =')
        );

        assert.ok(
            mock.calls[0].sql.includes('t.priority =')
        );
    });
});

test('getAgentQueue rejects invalid status', async () => {
    await withMock(async (mock) => {
        await assert.rejects(
            getAgentQueue({
                ...context,
                status: 'invalid'
            }),
            { statusCode: 400 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

test('getAgentQueue rejects invalid priority', async () => {
    await withMock(async (mock) => {
        await assert.rejects(
            getAgentQueue({
                ...context,
                priority: 'critical'
            }),
            { statusCode: 400 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

// =====================================================
// AGENT WORKLOAD TESTS
// =====================================================

test('getAgentWorkload resolves agent and returns metrics', async () => {
    await withMock(async (mock) => {
        const result = await getAgentWorkload({
            ...context,
            role: 'support_agent'
        });

        assert.equal(result.agent.id, agentId);

        assert.equal(
            result.metrics.active_tickets,
            6
        );

        assert.equal(
            result.metrics.workload_percentage,
            60
        );

        assert.equal(
            result.metrics.remaining_capacity,
            4
        );

        assert.equal(mock.calls.length, 2);
    });
});

test('support agent cannot inspect another agent workload', async () => {
    await withMock(async (mock) => {
        await assert.rejects(
            getAgentWorkload({
                ...context,
                role: 'support_agent',
                targetMemberId
            }),
            { statusCode: 403 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

test('admin can request another agent workload', async () => {
    await withMock(async (mock) => {
        await getAgentWorkload({
            ...context,
            role: 'admin',
            targetMemberId
        });

        assert.equal(
            mock.calls[0].params[1],
            targetMemberId
        );
    });
});

// =====================================================
// ORGANIZATION DASHBOARD TESTS
// =====================================================

test('getOrganizationDashboard returns organization metrics', async () => {
    await withMock(async (mock) => {
        const result = await getOrganizationDashboard(context);

        assert.equal(
            result.tickets.total_tickets,
            20
        );

        assert.equal(
            result.agentCount,
            1
        );

        assert.equal(
            result.agents[0].agent_id,
            agentId
        );

        assert.ok(result.generatedAt);

        assert.equal(mock.calls.length, 2);
    });
});

test('support agent cannot access organization dashboard', async () => {
    await withMock(async (mock) => {
        await assert.rejects(
            getOrganizationDashboard({
                ...context,
                role: 'support_agent'
            }),
            { statusCode: 403 }
        );

        assert.equal(mock.calls.length, 0);
    });
});

test('dashboard rejects invalid organization context', async () => {
    await withMock(async (mock) => {
        await assert.rejects(
            getAgentQueue({
                ...context,
                organizationId: 'invalid'
            }),
            { statusCode: 403 }
        );

        assert.equal(mock.calls.length, 0);
    });
});
