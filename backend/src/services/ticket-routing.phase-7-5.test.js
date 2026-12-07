import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createTicketRoutingService
} from './ticket-routing.service.js';


const TICKET_ID =
    '11111111-1111-4111-8111-111111111111';

const ORGANIZATION_ID =
    '22222222-2222-4222-8222-222222222222';

const MEMBER_ID =
    '33333333-3333-4333-8333-333333333333';

const AGENT_ID =
    '44444444-4444-4444-8444-444444444444';

const CONVERSATION_ID =
    '55555555-5555-4555-8555-555555555555';

const ASSIGNMENT_ID =
    '66666666-6666-4666-8666-666666666666';


function createTicket(overrides = {}) {
    return {
        id: TICKET_ID,
        organization_id: ORGANIZATION_ID,
        conversation_id: CONVERSATION_ID,
        assigned_agent_id: null,
        status: 'open',
        priority: 'medium',
        category: 'TECHNICAL',
        severity: 'medium',
        priority_score: 50,
        ...overrides
    };
}


function createAgent(overrides = {}) {
    return {
        support_agent_id: AGENT_ID,
        organization_member_id: MEMBER_ID,
        skills: ['technical', 'software', 'bug'],
        matched_skills: ['technical', 'software'],
        max_active_tickets: 10,
        active_ticket_count: 3,
        workload_ratio: 0.3,
        last_assigned_at: null,
        created_at: new Date(),
        ...overrides
    };
}


function createMockPool({
    ticket = createTicket(),
    agent = createAgent(),
    updateRowCount = 1,
    conversationRowCount = 1,
    assignmentError = null
} = {}) {
    const calls = [];

    const client = {
        async query(sql, params = []) {
            calls.push({ sql, params });

            const query = sql.trim();

            if (
                ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(query)
            ) {
                return { rowCount: null, rows: [] };
            }

            if (
                sql.includes('FROM public.tickets') &&
                sql.includes('FOR UPDATE;')
            ) {
                return {
                    rowCount: ticket ? 1 : 0,
                    rows: ticket ? [ticket] : []
                };
            }

            if (
                sql.includes('FROM public.support_agents sa')
            ) {
                return {
                    rowCount: agent ? 1 : 0,
                    rows: agent ? [agent] : []
                };
            }

            if (
                sql.includes('UPDATE public.tickets')
            ) {
                return {
                    rowCount: updateRowCount,
                    rows: []
                };
            }

            if (
                sql.includes('UPDATE public.ticket_assignments')
            ) {
                return { rowCount: 0, rows: [] };
            }

            if (
                sql.includes('INSERT INTO public.ticket_assignments')
            ) {
                if (assignmentError) {
                    throw assignmentError;
                }

                return {
                    rowCount: 1,
                    rows: [{
                        id: ASSIGNMENT_ID,
                        ticket_id: TICKET_ID,
                        support_agent_id: AGENT_ID,
                        assigned_by_member_id: MEMBER_ID,
                        assigned_at: new Date()
                    }]
                };
            }

            if (
                sql.includes('UPDATE public.support_agents')
            ) {
                return { rowCount: 1, rows: [] };
            }

            if (
                sql.includes('UPDATE public.conversations')
            ) {
                return {
                    rowCount: conversationRowCount,
                    rows: []
                };
            }

            throw new Error(`Unexpected SQL: ${sql}`);
        },

        release() {
            calls.push({ sql: 'RELEASE', params: [] });
        }
    };

    return {
        dbPool: {
            async connect() {
                return client;
            }
        },
        calls
    };
}


function createInput(overrides = {}) {
    return {
        ticketId: TICKET_ID,
        organizationId: ORGANIZATION_ID,
        assignedByMemberId: MEMBER_ID,
        ...overrides
    };
}


// =====================================================
// 1. TENANT ISOLATION
// =====================================================

test(
    'ticket lookup is scoped to the requested organization',
    async () => {
        const mock = createMockPool();

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await service.autoAssignTicket(createInput());

        const ticketQuery = mock.calls.find(
            call =>
                call.sql.includes('FROM public.tickets') &&
                call.sql.includes('FOR UPDATE;')
        );

        assert.ok(ticketQuery);

        assert.deepEqual(
            ticketQuery.params,
            [TICKET_ID, ORGANIZATION_ID]
        );

        assert.match(
            ticketQuery.sql,
            /organization_id\s*=\s*\$2/
        );
    }
);


// =====================================================
// 2. AGENT TENANT ISOLATION
// =====================================================

test(
    'agent selection is restricted to the ticket organization',
    async () => {
        const mock = createMockPool();

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await service.autoAssignTicket(createInput());

        const agentQuery = mock.calls.find(
            call =>
                call.sql.includes(
                    'FROM public.support_agents sa'
                )
        );

        assert.ok(agentQuery);

        assert.equal(
            agentQuery.params[0],
            ORGANIZATION_ID
        );

        assert.match(
            agentQuery.sql,
            /om\.organization_id\s*=\s*\$1/
        );
    }
);


// =====================================================
// 3. AGENT ELIGIBILITY
// =====================================================

test(
    'agent selection enforces active role and availability',
    async () => {
        const mock = createMockPool();

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await service.autoAssignTicket(createInput());

        const agentQuery = mock.calls.find(
            call =>
                call.sql.includes(
                    'FROM public.support_agents sa'
                )
        );

        assert.match(
            agentQuery.sql,
            /om\.status\s*=\s*'active'/
        );

        assert.match(
            agentQuery.sql,
            /om\.role\s*=\s*'support_agent'/
        );

        assert.match(
            agentQuery.sql,
            /sa\.availability_status\s*=\s*'available'/
        );

        assert.match(
            agentQuery.sql,
            /workload\.active_ticket_count\s*</
        );
    }
);


// =====================================================
// 4. PRIORITY-AWARE ROUTING
// =====================================================

test(
    'critical tickets receive priority score 95 or higher',
    async () => {
        const mock = createMockPool({
            ticket: createTicket({
                priority: 'P1_CRITICAL',
                priority_score: 95
            })
        });

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        const result = await service.autoAssignTicket(
            createInput()
        );

        const agentQuery = mock.calls.find(
            call =>
                call.sql.includes(
                    'FROM public.support_agents sa'
                )
        );

        assert.equal(agentQuery.params[2], 95);

        assert.equal(
            result.routing.priority,
            'urgent'
        );

        assert.equal(
            result.routing.priorityRank,
            1
        );
    }
);


// =====================================================
// 5. SKILL MATCHING
// =====================================================

test(
    'technical tickets require technical agent skills',
    async () => {
        const mock = createMockPool({
            ticket: createTicket({
                category: 'TECHNICAL'
            })
        });

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        const result = await service.autoAssignTicket(
            createInput()
        );

        const agentQuery = mock.calls.find(
            call =>
                call.sql.includes(
                    'FROM public.support_agents sa'
                )
        );

        const requiredSkills = agentQuery.params[1];

        assert.ok(requiredSkills.includes('technical'));
        assert.ok(requiredSkills.includes('software'));

        assert.ok(
            result.routing.matchedSkills.length > 0
        );
    }
);


// =====================================================
// 6. WORKLOAD BALANCING
// =====================================================

test(
    'agent selection considers workload and fairness',
    async () => {
        const mock = createMockPool();

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await service.autoAssignTicket(createInput());

        const agentQuery = mock.calls.find(
            call =>
                call.sql.includes(
                    'FROM public.support_agents sa'
                )
        );

        assert.match(
            agentQuery.sql,
            /workload_ratio/
        );

        assert.match(
            agentQuery.sql,
            /active_ticket_count/
        );

        assert.match(
            agentQuery.sql,
            /last_assigned_at ASC NULLS FIRST/
        );

        assert.match(
            agentQuery.sql,
            /FOR UPDATE OF sa SKIP LOCKED/
        );
    }
);


// =====================================================
// 7. ASSIGNMENT ATOMICITY
// =====================================================

test(
    'ticket assignment failure rolls back the transaction',
    async () => {
        const mock = createMockPool({
            updateRowCount: 0
        });

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await assert.rejects(
            () => service.autoAssignTicket(createInput()),
            error => error.statusCode === 409
        );

        assert.ok(
            mock.calls.some(
                call => call.sql.trim() === 'ROLLBACK'
            )
        );

        assert.ok(
            mock.calls.some(
                call => call.sql === 'RELEASE'
            )
        );
    }
);


// =====================================================
// 8. ASSIGNMENT HISTORY ATOMICITY
// =====================================================

test(
    'assignment history failure rolls back ticket assignment',
    async () => {
        const mock = createMockPool({
            assignmentError: new Error(
                'Assignment history insertion failed'
            )
        });

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await assert.rejects(
            () => service.autoAssignTicket(createInput()),
            /Assignment history insertion failed/
        );

        assert.ok(
            mock.calls.some(
                call => call.sql.trim() === 'ROLLBACK'
            )
        );
    }
);


// =====================================================
// 9. CONVERSATION SYNCHRONIZATION
// =====================================================

test(
    'conversation assignment is synchronized in the same transaction',
    async () => {
        const mock = createMockPool();

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        await service.autoAssignTicket(createInput());

        const conversationQuery = mock.calls.find(
            call =>
                call.sql.includes(
                    'UPDATE public.conversations'
                )
        );

        assert.ok(conversationQuery);

        assert.deepEqual(
            conversationQuery.params,
            [
                AGENT_ID,
                CONVERSATION_ID,
                ORGANIZATION_ID
            ]
        );

        const commitIndex = mock.calls.findIndex(
            call => call.sql.trim() === 'COMMIT'
        );

        const conversationIndex = mock.calls.findIndex(
            call =>
                call.sql.includes(
                    'UPDATE public.conversations'
                )
        );

        assert.ok(conversationIndex < commitIndex);
    }
);


// =====================================================
// 10. NO AGENT FALLBACK
// =====================================================

test(
    'ticket remains unassigned when no eligible agent exists',
    async () => {
        const mock = createMockPool({
            agent: null
        });

        const service = createTicketRoutingService({
            dbPool: mock.dbPool
        });

        const result = await service.autoAssignTicket(
            createInput()
        );

        assert.equal(result.assigned, false);
        assert.equal(result.reason, 'no_eligible_agent');

        assert.ok(
            mock.calls.some(
                call => call.sql.trim() === 'COMMIT'
            )
        );

        assert.equal(
            mock.calls.some(
                call => call.sql.includes(
                    'INSERT INTO public.ticket_assignments'
                )
            ),
            false
        );
    }
);