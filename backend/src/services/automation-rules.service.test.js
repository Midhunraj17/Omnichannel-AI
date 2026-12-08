import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createAutomationRulesService
} from './automation-rules.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const RULE_ID =
    '22222222-2222-4222-8222-222222222222';

const MEMBER_ID =
    '33333333-3333-4333-8333-333333333333';


const validConditions = {

    match: 'all',

    rules: [

        {

            field: 'priority',

            operator: 'eq',

            value: 'critical'

        }

    ]

};


const validActions = [

    {

        type: 'set_priority',

        config: {

            priority: 'urgent'

        }

    }

];


const createMockDb = (responses = []) => {

    const calls = [];

    return {

        calls,

        async query(sql, params) {

            calls.push({
                sql,
                params
            });

            const response = responses.shift();

            if (response instanceof Error) {

                throw response;

            }

            return response ?? {

                rows: [],

                rowCount: 0

            };

        }

    };

};


// ============================================================
// CONTEXT VALIDATION
// ============================================================

test(

    'rejects invalid organization ID',

    async () => {

        const db = createMockDb();

        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.getRules({

                organizationId: 'invalid',

                role: 'owner'

            }),

            error => error.statusCode === 400

        );


        assert.equal(db.calls.length, 0);

    }

);


test(

    'rejects support agent rule management',

    async () => {

        const db = createMockDb();

        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.getRules({

                organizationId: ORGANIZATION_ID,

                role: 'support_agent'

            }),

            error => error.statusCode === 403

        );


        assert.equal(db.calls.length, 0);

    }

);


// ============================================================
// RULE CREATION
// ============================================================

test(

    'creates a valid automation rule',

    async () => {

        const db = createMockDb([{

            rows: [{

                id: RULE_ID,

                organization_id: ORGANIZATION_ID,

                rule_name: 'Critical ticket escalation',

                trigger_event: 'ticket_created',

                is_enabled: true

            }],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.createRule({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            memberId: MEMBER_ID,

            ruleName: 'Critical ticket escalation',

            triggerEvent: 'ticket_created',

            conditions: validConditions,

            actions: validActions

        });


        assert.equal(result.success, true);

        assert.equal(

            result.rule.rule_name,

            'Critical ticket escalation'

        );


        assert.equal(db.calls.length, 1);

        assert.match(

            db.calls[0].sql,

            /INSERT INTO public\.automation_rules/

        );

    }

);


test(

    'rejects unsupported trigger events',

    async () => {

        const db = createMockDb();

        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.createRule({

                organizationId: ORGANIZATION_ID,

                role: 'owner',

                memberId: MEMBER_ID,

                ruleName: 'Invalid rule',

                triggerEvent: 'unknown_event',

                actions: validActions

            }),

            error => error.statusCode === 400

        );


        assert.equal(db.calls.length, 0);

    }

);


test(

    'rejects unsupported condition fields',

    async () => {

        const db = createMockDb();

        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.createRule({

                organizationId: ORGANIZATION_ID,

                role: 'owner',

                memberId: MEMBER_ID,

                ruleName: 'Invalid condition',

                triggerEvent: 'ticket_created',

                conditions: {

                    match: 'all',

                    rules: [

                        {

                            field: 'password',

                            operator: 'eq',

                            value: 'secret'

                        }

                    ]

                },

                actions: validActions

            }),

            error => error.statusCode === 400

        );

    }

);


test(

    'rejects unsupported actions',

    async () => {

        const db = createMockDb();

        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.createRule({

                organizationId: ORGANIZATION_ID,

                role: 'owner',

                memberId: MEMBER_ID,

                ruleName: 'Invalid action',

                triggerEvent: 'ticket_created',

                actions: [

                    {

                        type: 'execute_arbitrary_code',

                        config: {}

                    }

                ]

            }),

            error => error.statusCode === 400

        );

    }

);


// ============================================================
// RULE RETRIEVAL
// ============================================================

test(

    'retrieves paginated automation rules',

    async () => {

        const db = createMockDb([

            {

                rows: [

                    {

                        id: RULE_ID,

                        rule_name: 'Critical escalation'

                    }

                ],

                rowCount: 1

            },

            {

                rows: [

                    {

                        total: 1

                    }

                ],

                rowCount: 1

            }

        ]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.getRules({

            organizationId: ORGANIZATION_ID,

            role: 'admin',

            page: 1,

            limit: 20

        });


        assert.equal(result.rules.length, 1);

        assert.equal(result.pagination.total, 1);

        assert.equal(db.calls.length, 2);

    }

);


test(

    'retrieves one automation rule',

    async () => {

        const db = createMockDb([{

            rows: [{

                id: RULE_ID,

                rule_name: 'Critical escalation'

            }],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.getRule({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            ruleId: RULE_ID

        });


        assert.equal(result.id, RULE_ID);

    }

);


test(

    'returns 404 for missing rule',

    async () => {

        const db = createMockDb([{

            rows: [],

            rowCount: 0

        }]);


        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.getRule({

                organizationId: ORGANIZATION_ID,

                role: 'owner',

                ruleId: RULE_ID

            }),

            error => error.statusCode === 404

        );

    }

);


// ============================================================
// RULE UPDATES
// ============================================================

test(

    'updates an automation rule',

    async () => {

        const db = createMockDb([{

            rows: [{

                id: RULE_ID,

                rule_name: 'Updated rule',

                version: 2

            }],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.updateRule({

            organizationId: ORGANIZATION_ID,

            role: 'admin',

            memberId: MEMBER_ID,

            ruleId: RULE_ID,

            updates: {

                ruleName: 'Updated rule',

                priority: 20

            }

        });


        assert.equal(result.success, true);

        assert.equal(result.rule.version, 2);

        assert.match(

            db.calls[0].sql,

            /version = version \+ 1/

        );

    }

);


test(

    'rejects empty rule updates',

    async () => {

        const db = createMockDb();

        const service =
            createAutomationRulesService({ db });


        await assert.rejects(

            () => service.updateRule({

                organizationId: ORGANIZATION_ID,

                role: 'owner',

                memberId: MEMBER_ID,

                ruleId: RULE_ID,

                updates: {}

            }),

            error => error.statusCode === 400

        );

    }

);


// ============================================================
// RULE ACTIVATION
// ============================================================

test(

    'enables an automation rule',

    async () => {

        const db = createMockDb([{

            rows: [{

                id: RULE_ID,

                is_enabled: true

            }],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.setRuleEnabled({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            memberId: MEMBER_ID,

            ruleId: RULE_ID,

            enabled: true

        });


        assert.equal(result.rule.is_enabled, true);

    }

);


test(

    'disables an automation rule',

    async () => {

        const db = createMockDb([{

            rows: [{

                id: RULE_ID,

                is_enabled: false

            }],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.setRuleEnabled({

            organizationId: ORGANIZATION_ID,

            role: 'admin',

            memberId: MEMBER_ID,

            ruleId: RULE_ID,

            enabled: false

        });


        assert.equal(result.rule.is_enabled, false);

    }

);


// ============================================================
// RULE DELETION
// ============================================================

test(

    'deletes an automation rule',

    async () => {

        const db = createMockDb([{

            rows: [{

                id: RULE_ID,

                rule_name: 'Old rule'

            }],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.deleteRule({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            ruleId: RULE_ID

        });


        assert.equal(result.success, true);

        assert.equal(result.deletedRule.id, RULE_ID);

    }

);


// ============================================================
// RULE EVALUATION
// ============================================================

test(

    'matches a rule when all conditions are satisfied',

    async () => {

        const db = createMockDb([{

            rows: [

                {

                    id: RULE_ID,

                    rule_name: 'Critical escalation',

                    conditions: {

                        match: 'all',

                        rules: [

                            {

                                field: 'priority',

                                operator: 'eq',

                                value: 'critical'

                            },

                            {

                                field: 'severity',

                                operator: 'eq',

                                value: 'high'

                            }

                        ]

                    },

                    actions: validActions,

                    priority: 10,

                    stop_on_match: false

                }

            ],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.previewRules({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            triggerEvent: 'ticket_created',

            context: {

                priority: 'critical',

                severity: 'high'

            }

        });


        assert.equal(result.evaluatedCount, 1);

        assert.equal(result.matchedCount, 1);

        assert.equal(result.matchedRules.length, 1);

        assert.equal(result.executionPerformed, false);

    }

);


test(

    'does not match when an all condition fails',

    async () => {

        const db = createMockDb([{

            rows: [

                {

                    id: RULE_ID,

                    rule_name: 'Critical escalation',

                    conditions: {

                        match: 'all',

                        rules: [

                            {

                                field: 'priority',

                                operator: 'eq',

                                value: 'critical'

                            },

                            {

                                field: 'severity',

                                operator: 'eq',

                                value: 'high'

                            }

                        ]

                    },

                    actions: validActions,

                    priority: 10,

                    stop_on_match: false

                }

            ],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.previewRules({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            triggerEvent: 'ticket_created',

            context: {

                priority: 'low',

                severity: 'high'

            }

        });


        assert.equal(result.matchedCount, 0);

    }

);


test(

    'supports any condition matching',

    async () => {

        const db = createMockDb([{

            rows: [

                {

                    id: RULE_ID,

                    rule_name: 'High priority rule',

                    conditions: {

                        match: 'any',

                        rules: [

                            {

                                field: 'priority',

                                operator: 'eq',

                                value: 'critical'

                            },

                            {

                                field: 'severity',

                                operator: 'eq',

                                value: 'high'

                            }

                        ]

                    },

                    actions: validActions,

                    priority: 10,

                    stop_on_match: false

                }

            ],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.previewRules({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            triggerEvent: 'ticket_created',

            context: {

                priority: 'low',

                severity: 'high'

            }

        });


        assert.equal(result.matchedCount, 1);

    }

);


test(

    'respects stop_on_match',

    async () => {

        const db = createMockDb([{

            rows: [

                {

                    id: RULE_ID,

                    rule_name: 'First rule',

                    conditions: {

                        match: 'all',

                        rules: []

                    },

                    actions: validActions,

                    priority: 1,

                    stop_on_match: true

                },

                {

                    id: '44444444-4444-4444-8444-444444444444',

                    rule_name: 'Second rule',

                    conditions: {

                        match: 'all',

                        rules: []

                    },

                    actions: validActions,

                    priority: 2,

                    stop_on_match: false

                }

            ],

            rowCount: 2

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.previewRules({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            triggerEvent: 'ticket_created',

            context: {}

        });


        assert.equal(result.evaluatedCount, 1);

        assert.equal(result.matchedCount, 1);

    }

);


test(

    'does not execute actions during preview',

    async () => {

        const db = createMockDb([{

            rows: [

                {

                    id: RULE_ID,

                    rule_name: 'Preview only',

                    conditions: {

                        match: 'all',

                        rules: []

                    },

                    actions: validActions,

                    priority: 1,

                    stop_on_match: false

                }

            ],

            rowCount: 1

        }]);


        const service =
            createAutomationRulesService({ db });


        const result = await service.previewRules({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            triggerEvent: 'ticket_created',

            context: {}

        });


        assert.equal(result.executionPerformed, false);

    }

);