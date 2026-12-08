import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createAutomationWorkflowService
} from './automation-workflow.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const MEMBER_ID =
    '22222222-2222-4222-8222-222222222222';

const TICKET_ID =
    '33333333-3333-4333-8333-333333333333';

const RULE_ID =
    '44444444-4444-4444-8444-444444444444';

const EVENT_KEY =
    '55555555-5555-4555-8555-555555555555';


const createRule = (overrides = {}) => ({

    id: RULE_ID,

    rule_name: 'Critical ticket automation',

    trigger_event: 'ticket_created',

    conditions: {

        match: 'all',

        rules: [

            {

                field: 'priority',

                operator: 'eq',

                value: 'urgent'

            }

        ]

    },

    actions: [

        {

            type: 'add_internal_note',

            config: {

                text: 'Automatically processed.'

            }

        }

    ],

    priority: 10,

    stop_on_match: false,

    ...overrides

});


const createMockDb = ({
    ticket = {
        id: TICKET_ID,
        organization_id: ORGANIZATION_ID,
        status: 'open',
        priority: 'urgent',
        severity: 'high'
    },
    rules = [createRule()],
    existingExecution = false,
    actionError = null
} = {}) => {

    const calls = [];

    let released = false;

    const query = async (sql, params = []) => {

        calls.push({
            sql,
            params
        });

        // Ticket lookup
        if (sql.includes('FROM public.tickets')) {

            return {
                rowCount: ticket ? 1 : 0,
                rows: ticket ? [ticket] : []
            };

        }

        // Automation rules lookup
        if (sql.includes('FROM public.automation_rules')) {

            return {
                rowCount: rules.length,
                rows: rules
            };

        }

        // Existing execution lookup
        if (
            sql.includes(
                'FROM public.automation_workflow_executions'
            ) &&
            sql.includes('event_key')
        ) {

            return {
                rowCount: existingExecution ? 1 : 0,

                rows: existingExecution
                    ? [
                        {
                            id: 'existing-execution',
                            status: 'completed'
                        }
                    ]
                    : []
            };

        }

        // Execution history count
        if (sql.includes('COUNT(*)')) {

            return {
                rowCount: 1,

                rows: [
                    {
                        total: 1
                    }
                ]
            };

        }

        // Execution history records
        if (
            sql.includes(
                'FROM public.automation_workflow_executions'
            )
        ) {

            return {
                rowCount: 1,

                rows: [
                    {
                        id: 'history-execution',
                        ticket_id: TICKET_ID,
                        rule_id: RULE_ID,
                        status: 'completed'
                    }
                ]
            };

        }

        // Execution insertion
        if (
            sql.includes(
                'INSERT INTO public.automation_workflow_executions'
            )
        ) {

            return {
                rowCount: 1,

                rows: [
                    {
                        id: 'new-execution'
                    }
                ]
            };

        }

        // Simulated action failure
        if (
            actionError &&
            sql.includes(
                'INSERT INTO public.ticket_comments'
            )
        ) {

            throw actionError;

        }

        return {
            rowCount: 1,
            rows: []
        };

    };

    const client = {

        query,

        release() {
            released = true;
        }

    };

    return {

        calls,

        client,

        released: () => released,

        async query(...args) {
            return query(...args);
        },

        async connect() {
            return client;
        }

    };

};


// ============================================================
// VALIDATION
// ============================================================

test(
    'rejects invalid organization context',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        await assert.rejects(

            service.executeWorkflow({

                organizationId: 'invalid',

                memberId: MEMBER_ID,

                role: 'owner',

                ticketId: TICKET_ID,

                triggerEvent: 'ticket_created'

            }),

            /Invalid organization authorization context/

        );

    }
);


test(
    'rejects unauthorized roles',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        await assert.rejects(

            service.executeWorkflow({

                organizationId: ORGANIZATION_ID,

                memberId: MEMBER_ID,

                role: 'support_agent',

                ticketId: TICKET_ID,

                triggerEvent: 'ticket_created'

            }),

            /Only organization owners/

        );

    }
);


test(
    'rejects invalid ticket IDs',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        await assert.rejects(

            service.executeWorkflow({

                organizationId: ORGANIZATION_ID,

                memberId: MEMBER_ID,

                role: 'owner',

                ticketId: 'invalid',

                triggerEvent: 'ticket_created'

            }),

            /Invalid ticket ID/

        );

    }
);


test(
    'rejects unsupported trigger events',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        await assert.rejects(

            service.executeWorkflow({

                organizationId: ORGANIZATION_ID,

                memberId: MEMBER_ID,

                role: 'owner',

                ticketId: TICKET_ID,

                triggerEvent: 'unknown_event'

            }),

            /Unsupported automation trigger/

        );

    }
);


// ============================================================
// RULE MATCHING
// ============================================================

test(
    'executes a matching automation rule',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        const result = await service.executeWorkflow({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            ticketId: TICKET_ID,

            triggerEvent: 'ticket_created',

            eventKey: EVENT_KEY

        });


        assert.equal(
            result.matchedCount,
            1
        );


        assert.equal(
            result.executions[0].status,
            'completed'
        );


        assert.equal(
            result.executions[0].executionId,
            'new-execution'
        );


        assert.equal(
            result.success,
            true
        );

    }
);


test(
    'does not execute a non-matching rule',
    async () => {

        const db = createMockDb({

            ticket: {

                id: TICKET_ID,

                organization_id: ORGANIZATION_ID,

                priority: 'low',

                status: 'open'

            }

        });

        const service =
            createAutomationWorkflowService({ db });


        const result = await service.executeWorkflow({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            ticketId: TICKET_ID,

            triggerEvent: 'ticket_created',

            eventKey: EVENT_KEY

        });


        assert.equal(
            result.matchedCount,
            0
        );


        assert.equal(
            result.executions.length,
            0
        );

    }
);


test(
    'skips duplicate event and rule combinations',
    async () => {

        const db = createMockDb({

            existingExecution: true

        });

        const service =
            createAutomationWorkflowService({ db });


        const result = await service.executeWorkflow({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            ticketId: TICKET_ID,

            triggerEvent: 'ticket_created',

            eventKey: EVENT_KEY

        });


        assert.equal(
            result.executions[0].status,
            'skipped'
        );


        assert.equal(
            result.executions[0].reason,
            'duplicate_event'
        );

    }
);


// ============================================================
// RULE PRIORITY
// ============================================================

test(
    'respects stop_on_match',
    async () => {

        const firstRule = createRule({

            id: RULE_ID,

            stop_on_match: true

        });


        const secondRule = createRule({

            id: '66666666-6666-4666-8666-666666666666',

            rule_name: 'Second rule',

            stop_on_match: false

        });


        const db = createMockDb({

            rules: [

                firstRule,

                secondRule

            ]

        });


        const service =
            createAutomationWorkflowService({ db });


        const result = await service.executeWorkflow({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            ticketId: TICKET_ID,

            triggerEvent: 'ticket_created',

            eventKey: EVENT_KEY

        });


        assert.equal(
            result.matchedCount,
            1
        );

    }
);


// ============================================================
// ACTION EXECUTION
// ============================================================

test(
    'executes internal note action',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        const result = await service.executeWorkflow({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            ticketId: TICKET_ID,

            triggerEvent: 'ticket_created',

            eventKey: EVENT_KEY

        });


        const commentInsert = db.calls.some(

            call => call.sql.includes(
                'INSERT INTO public.ticket_comments'
            )

        );


        assert.equal(
            commentInsert,
            true
        );


        assert.equal(
            result.success,
            true
        );

    }
);


test(
    'records failed execution when an action fails',
    async () => {

        const db = createMockDb({

            actionError: new Error(
                'Simulated action failure'
            )

        });

        const service =
            createAutomationWorkflowService({ db });


        const result = await service.executeWorkflow({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            ticketId: TICKET_ID,

            triggerEvent: 'ticket_created',

            eventKey: EVENT_KEY

        });


        assert.equal(
            result.executions[0].status,
            'failed'
        );


        assert.match(
            result.executions[0].error,
            /Simulated action failure/
        );


        assert.equal(
            result.success,
            false
        );

    }
);


// ============================================================
// EXECUTION HISTORY
// ============================================================

test(
    'returns paginated workflow execution history',
    async () => {

        const db = createMockDb();

        const service =
            createAutomationWorkflowService({ db });


        const result = await service.getExecutionHistory({

            organizationId: ORGANIZATION_ID,

            memberId: MEMBER_ID,

            role: 'owner',

            page: 1,

            limit: 20

        });


        assert.ok(
            Array.isArray(result.executions)
        );


        assert.equal(
            result.pagination.page,
            1
        );


        assert.equal(
            result.pagination.limit,
            20
        );

    }
);