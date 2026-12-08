import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createAutomationGovernanceController
} from './automation-governance.controller.js';

import {
    createAutomationWorkflowController
} from './automation-workflow.controller.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const MEMBER_ID =
    '22222222-2222-4222-8222-222222222222';

const TICKET_ID =
    '33333333-3333-4333-8333-333333333333';

const EVENT_KEY =
    '44444444-4444-4444-8444-444444444444';


const createRequest = ({
    body = {},
    query = {},
    role = 'admin'
} = {}) => ({
    organization: {
        id: ORGANIZATION_ID,
        memberId: MEMBER_ID,
        role
    },
    body,
    query,
    ip: '127.0.0.1',
    get: () => 'phase9-integration-test'
});


const createResponse = () => {
    const response = {
        statusCode: null,
        payload: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(payload) {
            this.payload = payload;
            return this;
        }
    };

    return response;
};


const createNext = () => {
    const state = {
        error: null
    };

    const next = error => {
        state.error = error ?? null;
    };

    return {
        next,
        state
    };
};


// ============================================================
// 1. GOVERNANCE POLICY CONTROLLER
// ============================================================

test(
    'Phase 9 integration: governance policy can be retrieved',
    async () => {

        const expectedPolicy = {
            workflow_enabled: true,
            allowed_triggers: [
                'ticket_created',
                'ticket_status_changed'
            ],
            blocked_actions: [
                'send_notification'
            ],
            max_executions_per_minute: 30,
            max_executions_per_hour: 500,
            max_actions_per_execution: 10
        };

        const controller =
            createAutomationGovernanceController({
                getPolicyFn: async context => {

                    assert.equal(
                        context.organizationId,
                        ORGANIZATION_ID
                    );

                    assert.equal(
                        context.memberId,
                        MEMBER_ID
                    );

                    assert.equal(
                        context.role,
                        'admin'
                    );

                    return expectedPolicy;
                }
            });

        const req = createRequest();

        const res = createResponse();

        const { next, state } = createNext();

        await controller.getPolicy(
            req,
            res,
            next
        );

        assert.equal(state.error, null);

        assert.equal(res.statusCode, 200);

        assert.equal(
            res.payload.success,
            true
        );

        assert.deepEqual(
            res.payload.data,
            expectedPolicy
        );
    }
);


// ============================================================
// 2. GOVERNANCE POLICY UPDATE
// ============================================================

test(
    'Phase 9 integration: governance policy can be updated',
    async () => {

        const updates = {
            workflowEnabled: false,
            maxExecutionsPerMinute: 25
        };

        let receivedContext;

        const controller =
            createAutomationGovernanceController({

                updatePolicyFn: async context => {

                    receivedContext = context;

                    return {
                        workflow_enabled:
                            context.workflowEnabled,

                        max_executions_per_minute:
                            context.maxExecutionsPerMinute
                    };
                }
            });

        const req = createRequest({
            body: updates
        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.updatePolicy(
            req,
            res,
            next
        );

        assert.equal(state.error, null);

        assert.equal(res.statusCode, 200);

        assert.equal(
            receivedContext.organizationId,
            ORGANIZATION_ID
        );

        assert.equal(
            receivedContext.workflowEnabled,
            false
        );

        assert.equal(
            receivedContext.maxExecutionsPerMinute,
            25
        );

        assert.equal(
            res.payload.success,
            true
        );
    }
);


// ============================================================
// 3. GOVERNANCE AUDIT HISTORY
// ============================================================

test(
    'Phase 9 integration: audit history supports filtering and pagination',
    async () => {

        let receivedContext;

        const expectedResult = {
            logs: [
                {
                    id: 'audit-1',
                    event_type: 'execution_blocked'
                }
            ],

            pagination: {
                page: 1,
                limit: 20,
                total: 1,
                totalPages: 1
            }
        };

        const controller =
            createAutomationGovernanceController({

                auditHistoryFn: async context => {

                    receivedContext = context;

                    return expectedResult;
                }
            });

        const req = createRequest({
            query: {
                eventType: 'execution_blocked',
                page: '1',
                limit: '20'
            }
        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.auditHistory(
            req,
            res,
            next
        );

        assert.equal(state.error, null);

        assert.equal(res.statusCode, 200);

        assert.equal(
            receivedContext.eventType,
            'execution_blocked'
        );

        assert.equal(
            receivedContext.page,
            '1'
        );

        assert.equal(
            receivedContext.limit,
            '20'
        );

        assert.deepEqual(
            res.payload.data,
            expectedResult
        );
    }
);


// ============================================================
// 4. COMPLETE WORKFLOW EXECUTION
// ============================================================

test(
    'Phase 9 integration: authorized workflow executes and records completion',
    async () => {

        const callOrder = [];

        const expectedExecution = {
            success: true,
            eventKey: EVENT_KEY,
            evaluatedCount: 3,
            matchedCount: 2,

            executions: [
                {
                    ruleId: 'rule-1',
                    status: 'completed'
                },
                {
                    ruleId: 'rule-2',
                    status: 'completed'
                }
            ]
        };

        const controller =
            createAutomationWorkflowController({

                authorizeFn: async context => {

                    callOrder.push('authorize');

                    assert.equal(
                        context.organizationId,
                        ORGANIZATION_ID
                    );

                    assert.equal(
                        context.ticketId,
                        TICKET_ID
                    );

                    assert.equal(
                        context.triggerEvent,
                        'ticket_created'
                    );

                    return {
                        allowed: true
                    };
                },

                executeFn: async context => {

                    callOrder.push('execute');

                    assert.equal(
                        context.organizationId,
                        ORGANIZATION_ID
                    );

                    assert.equal(
                        context.ticketId,
                        TICKET_ID
                    );

                    return expectedExecution;
                },

                auditFn: async context => {

                    callOrder.push('audit');

                    assert.equal(
                        context.eventType,
                        'execution_completed'
                    );

                    assert.equal(
                        context.executionStatus,
                        'completed'
                    );

                    assert.equal(
                        context.eventKey,
                        EVENT_KEY
                    );

                    assert.equal(
                        context.details.matchedCount,
                        2
                    );

                    return {
                        id: 'audit-completed'
                    };
                }
            });

        const req = createRequest({

            body: {
                ticketId: TICKET_ID,
                triggerEvent: 'ticket_created',
                eventKey: EVENT_KEY,
                context: {
                    priority: 'high'
                }
            }

        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.execute(
            req,
            res,
            next
        );

        assert.equal(state.error, null);

        assert.equal(res.statusCode, 200);

        assert.equal(
            res.payload.success,
            true
        );

        assert.deepEqual(
            callOrder,
            [
                'authorize',
                'execute',
                'audit'
            ]
        );
    }
);


// ============================================================
// 5. BLOCKED WORKFLOW
// ============================================================

test(
    'Phase 9 integration: blocked workflow never executes',
    async () => {

        let executionCalled = false;

        let auditCalled = false;

        const controller =
            createAutomationWorkflowController({

                authorizeFn: async () => {

                    throw Object.assign(
                        new Error(
                            'Automation workflows are disabled.'
                        ),
                        {
                            statusCode: 403
                        }
                    );
                },

                executeFn: async () => {

                    executionCalled = true;

                    return {
                        success: true
                    };
                },

                auditFn: async () => {

                    auditCalled = true;
                }
            });

        const req = createRequest({

            body: {
                ticketId: TICKET_ID,
                triggerEvent: 'ticket_created',
                eventKey: EVENT_KEY
            }

        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.execute(
            req,
            res,
            next
        );

        assert.equal(
            executionCalled,
            false
        );

        assert.equal(
            auditCalled,
            false
        );

        assert.equal(
            state.error.statusCode,
            403
        );
    }
);


// ============================================================
// 6. FAILED WORKFLOW AUDIT
// ============================================================

test(
    'Phase 9 integration: unsuccessful workflow records failure',
    async () => {

        let auditContext;

        const controller =
            createAutomationWorkflowController({

                authorizeFn: async () => ({
                    allowed: true
                }),

                executeFn: async () => ({
                    success: false,
                    eventKey: EVENT_KEY,
                    evaluatedCount: 2,
                    matchedCount: 1,
                    executions: [
                        {
                            ruleId: 'rule-1',
                            status: 'failed'
                        }
                    ]
                }),

                auditFn: async context => {

                    auditContext = context;

                    return {
                        id: 'audit-failed'
                    };
                }
            });

        const req = createRequest({

            body: {
                ticketId: TICKET_ID,
                triggerEvent: 'ticket_created',
                eventKey: EVENT_KEY
            }

        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.execute(
            req,
            res,
            next
        );

        assert.equal(state.error, null);

        assert.equal(res.statusCode, 200);

        assert.equal(
            auditContext.eventType,
            'execution_failed'
        );

        assert.equal(
            auditContext.executionStatus,
            'failed'
        );

        assert.equal(
            auditContext.details.matchedCount,
            1
        );
    }
);


// ============================================================
// 7. AUTHORIZATION FAILURE PROPAGATION
// ============================================================

test(
    'Phase 9 integration: authorization errors are forwarded',
    async () => {

        const authorizationError = Object.assign(
            new Error('Forbidden'),
            {
                statusCode: 403
            }
        );

        let executionCalled = false;

        const controller =
            createAutomationWorkflowController({

                authorizeFn: async () => {
                    throw authorizationError;
                },

                executeFn: async () => {

                    executionCalled = true;

                    return {
                        success: true
                    };
                }
            });

        const req = createRequest({

            body: {
                ticketId: TICKET_ID,
                triggerEvent: 'ticket_created',
                eventKey: EVENT_KEY
            }

        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.execute(
            req,
            res,
            next
        );

        assert.equal(
            state.error,
            authorizationError
        );

        assert.equal(
            executionCalled,
            false
        );
    }
);


// ============================================================
// 8. WORKFLOW HISTORY
// ============================================================

test(
    'Phase 9 integration: workflow history receives tenant context',
    async () => {

        let receivedContext;

        const expectedHistory = {
            executions: [],
            pagination: {
                page: 1,
                limit: 20,
                total: 0,
                totalPages: 0
            }
        };

        const controller =
            createAutomationWorkflowController({

                historyFn: async context => {

                    receivedContext = context;

                    return expectedHistory;
                }
            });

        const req = createRequest({

            query: {
                ticketId: TICKET_ID,
                page: '1',
                limit: '20'
            }

        });

        const res = createResponse();

        const { next, state } = createNext();

        await controller.history(
            req,
            res,
            next
        );

        assert.equal(state.error, null);

        assert.equal(res.statusCode, 200);

        assert.equal(
            receivedContext.organizationId,
            ORGANIZATION_ID
        );

        assert.equal(
            receivedContext.ticketId,
            TICKET_ID
        );

        assert.deepEqual(
            res.payload.data,
            expectedHistory
        );
    }
);