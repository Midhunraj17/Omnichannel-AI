import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createTicketSlaMonitorService
} from './ticket-sla-monitor.service.js';

const TICKET_ID =
    '11111111-1111-4111-8111-111111111111';

const ORGANIZATION_ID =
    '22222222-2222-4222-8222-222222222222';

const createTicket = (overrides = {}) => ({

    id: TICKET_ID,

    organization_id: ORGANIZATION_ID,

    status: 'open',

    priority: 'high',

    first_response_breached: true,

    resolution_breached: false,

    ...overrides

});

const createMockDatabase = ({

    tickets = [createTicket()],

    claimEvent = true

} = {}) => {

    const calls = [];

    const query = async (sql, params = []) => {

        calls.push({
            sql: sql.replace(/\s+/g, ' ').trim(),
            params
        });

        if (sql.includes('FROM public.tickets t')) {
            return {
                rows: tickets,
                rowCount: tickets.length
            };
        }

        if (sql.includes('INSERT INTO public.ticket_sla_events')) {

            return {
                rows: claimEvent
                    ? [{ id: '33333333-3333-4333-8333-333333333333' }]
                    : [],
                rowCount: claimEvent ? 1 : 0
            };

        }

        if (sql.includes('UPDATE public.ticket_sla_events')) {
            return {
                rows: [],
                rowCount: 1
            };
        }

        throw new Error(`Unexpected SQL: ${sql}`);

    };

    return {
        query,
        calls
    };

};

// =====================================================
// TEST 1
// =====================================================

test(
    'detects overdue tickets and triggers AI escalation',
    async () => {

        const db = createMockDatabase();

        let escalationCalled = false;

        const service = createTicketSlaMonitorService({

            dbPool: db,

            evaluateEscalationFn: async (payload) => {

                escalationCalled = true;

                assert.equal(
                    payload.ticketId,
                    TICKET_ID
                );

                return {
                    success: true
                };

            }

        });

        const result = await service.run();

        assert.equal(result.scanned, 1);

        assert.equal(result.processed, 1);

        assert.equal(escalationCalled, true);

    }
);

// =====================================================
// TEST 2
// =====================================================

test(
    'does not trigger duplicate SLA events',
    async () => {

        const db = createMockDatabase({
            claimEvent: false
        });

        let escalationCalled = false;

        const service = createTicketSlaMonitorService({

            dbPool: db,

            evaluateEscalationFn: async () => {

                escalationCalled = true;

            }

        });

        const result = await service.run();

        assert.equal(result.processed, 0);

        assert.equal(escalationCalled, false);

    }
);

// =====================================================
// TEST 3
// =====================================================

test(
    'records failed escalation for retry',
    async () => {

        const db = createMockDatabase();

        const service = createTicketSlaMonitorService({

            dbPool: db,

            evaluateEscalationFn: async () => {

                throw new Error(
                    'AI service unavailable'
                );

            }

        });

        const result = await service.run();

        assert.equal(result.failed, 1);

        assert.equal(result.processed, 0);

        assert.ok(
            db.calls.some(
                call =>
                    call.sql.includes(
                        "status = $1"
                    )
            )
        );

    }
);

// =====================================================
// TEST 4
// =====================================================

test(
    'does not invoke escalation when no tickets are overdue',
    async () => {

        const db = createMockDatabase({
            tickets: []
        });

        let escalationCalled = false;

        const service = createTicketSlaMonitorService({

            dbPool: db,

            evaluateEscalationFn: async () => {

                escalationCalled = true;

            }

        });

        const result = await service.run();

        assert.equal(result.scanned, 0);

        assert.equal(result.processed, 0);

        assert.equal(escalationCalled, false);

    }
);

// =====================================================
// TEST 5
// =====================================================

test(
    'detects both first response and resolution breaches',
    async () => {

        const db = createMockDatabase({

            tickets: [
                createTicket({
                    first_response_breached: true,
                    resolution_breached: true
                })
            ]

        });

        let escalationCalled = false;

        const service = createTicketSlaMonitorService({

            dbPool: db,

            evaluateEscalationFn: async () => {

                escalationCalled = true;

                return {
                    success: true
                };

            }

        });

        const result = await service.run();

        assert.equal(escalationCalled, true);

        assert.deepEqual(
            result.results[0].breachTypes,
            [
                'first_response',
                'resolution'
            ]
        );

    }
);