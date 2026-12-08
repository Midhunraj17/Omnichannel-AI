import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = [
    'owner',
    'admin'
];

const VALID_TRIGGERS = [
    'ticket_created',
    'ticket_updated',
    'ticket_status_changed',
    'ticket_priority_changed',
    'ticket_assigned',
    'ticket_escalated',
    'feedback_received'
];

const ALLOWED_FIELDS = [
    'status',
    'priority',
    'severity',
    'category',
    'subcategory',
    'channel',
    'source',
    'classification_confidence',
    'rating',
    'suggestion_accepted',
    'resolution_successful'
];

const ALLOWED_OPERATORS = [
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'gt',
    'gte',
    'lt',
    'lte',
    'exists'
];

const ALLOWED_ACTIONS = [
    'set_priority',
    'set_status',
    'assign_agent',
    'assign_team',
    'add_tag',
    'add_internal_note',
    'escalate_ticket',
    'send_notification'
];

const createError = (message, statusCode) => {

    const error = new Error(message);

    error.statusCode = statusCode;

    return error;

};


// ============================================================
// VALIDATION
// ============================================================

const validateContext = ({
    organizationId,
    role
}) => {

    if (!UUID_REGEX.test(organizationId ?? '')) {

        throw createError(
            'Invalid organization ID.',
            400
        );

    }

    if (!VALID_ROLES.includes(role)) {

        throw createError(
            'Only organization owners and administrators can manage automation rules.',
            403
        );

    }

};


const validateRuleId = ruleId => {

    if (!UUID_REGEX.test(ruleId ?? '')) {

        throw createError(
            'Invalid automation rule ID.',
            400
        );

    }

};


const validateTrigger = trigger => {

    if (!VALID_TRIGGERS.includes(trigger)) {

        throw createError(
            'Unsupported automation trigger.',
            400
        );

    }

};


// ============================================================
// CONDITION VALIDATION
// ============================================================

const validateConditions = conditions => {

    if (
        !conditions ||
        typeof conditions !== 'object' ||
        Array.isArray(conditions)
    ) {

        throw createError(
            'Conditions must be a JSON object.',
            400
        );

    }


    if (!['all', 'any'].includes(conditions.match)) {

        throw createError(
            'Condition match must be all or any.',
            400
        );

    }


    if (
        !Array.isArray(conditions.rules) ||
        conditions.rules.length > 30
    ) {

        throw createError(
            'Conditions must contain an array of up to 30 rules.',
            400
        );

    }


    for (const condition of conditions.rules) {

        if (
            !condition ||
            typeof condition !== 'object' ||
            Array.isArray(condition)
        ) {

            throw createError(
                'Each condition must be an object.',
                400
            );

        }


        if (!ALLOWED_FIELDS.includes(condition.field)) {

            throw createError(
                `Unsupported condition field: ${condition.field}`,
                400
            );

        }


        if (!ALLOWED_OPERATORS.includes(condition.operator)) {

            throw createError(
                `Unsupported condition operator: ${condition.operator}`,
                400
            );

        }


        if (
            condition.operator !== 'exists' &&
            !Object.prototype.hasOwnProperty.call(
                condition,
                'value'
            )
        ) {

            throw createError(
                'Condition value is required.',
                400
            );

        }


        if (
            ['in', 'not_in'].includes(condition.operator) &&
            (
                !Array.isArray(condition.value) ||
                condition.value.length > 50
            )
        ) {

            throw createError(
                'in and not_in operators require an array of up to 50 values.',
                400
            );

        }

    }

};


// ============================================================
// ACTION VALIDATION
// ============================================================

const validateActions = actions => {

    if (
        !Array.isArray(actions) ||
        actions.length < 1 ||
        actions.length > 20
    ) {

        throw createError(
            'A rule must contain between 1 and 20 actions.',
            400
        );

    }


    for (const action of actions) {

        if (
            !action ||
            typeof action !== 'object' ||
            Array.isArray(action)
        ) {

            throw createError(
                'Each action must be an object.',
                400
            );

        }


        if (!ALLOWED_ACTIONS.includes(action.type)) {

            throw createError(
                `Unsupported automation action: ${action.type}`,
                400
            );

        }


        const config = action.config ?? {};


        if (
            typeof config !== 'object' ||
            Array.isArray(config)
        ) {

            throw createError(
                'Action config must be an object.',
                400
            );

        }


        if (action.type === 'set_priority') {

            if (
                !['low', 'medium', 'high', 'urgent', 'critical']
                    .includes(config.priority)
            ) {

                throw createError(
                    'set_priority requires a valid priority.',
                    400
                );

            }

        }


        if (action.type === 'set_status') {

            if (
                !['open', 'in_progress', 'pending', 'resolved', 'closed']
                    .includes(config.status)
            ) {

                throw createError(
                    'set_status requires a valid status.',
                    400
                );

            }

        }


        if (
            action.type === 'assign_agent' &&
            !UUID_REGEX.test(config.agentId ?? '')
        ) {

            throw createError(
                'assign_agent requires a valid agentId.',
                400
            );

        }


        if (
            action.type === 'assign_team' &&
            (
                typeof config.team !== 'string' ||
                !config.team.trim() ||
                config.team.length > 120
            )
        ) {

            throw createError(
                'assign_team requires a valid team name.',
                400
            );

        }


        if (
            action.type === 'add_tag' &&
            (
                typeof config.tag !== 'string' ||
                !config.tag.trim() ||
                config.tag.length > 80
            )
        ) {

            throw createError(
                'add_tag requires a valid tag.',
                400
            );

        }


        if (
            action.type === 'add_internal_note' &&
            (
                typeof config.text !== 'string' ||
                !config.text.trim() ||
                config.text.length > 2000
            )
        ) {

            throw createError(
                'add_internal_note requires valid note text.',
                400
            );

        }


        if (
            action.type === 'send_notification' &&
            (
                typeof config.message !== 'string' ||
                !config.message.trim() ||
                config.message.length > 1000
            )
        ) {

            throw createError(
                'send_notification requires a valid message.',
                400
            );

        }

    }

};


// ============================================================
// CONDITION EVALUATION
// ============================================================

const evaluateCondition = (condition, context) => {

    const actual = context[condition.field];

    const expected = condition.value;


    switch (condition.operator) {

        case 'exists':

            return condition.value === true
                ? actual !== undefined && actual !== null
                : actual === undefined || actual === null;


        case 'eq':

            return actual === expected;


        case 'neq':

            return actual !== expected;


        case 'in':

            return condition.value.includes(actual);


        case 'not_in':

            return !condition.value.includes(actual);


        case 'contains':

            if (Array.isArray(actual)) {

                return actual.includes(expected);

            }

            if (typeof actual === 'string') {

                return actual.includes(String(expected));

            }

            return false;


        case 'gt':

            return (
                typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual > expected
            );


        case 'gte':

            return (
                typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual >= expected
            );


        case 'lt':

            return (
                typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual < expected
            );


        case 'lte':

            return (
                typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual <= expected
            );


        default:

            return false;

    }

};


const evaluateConditions = (conditions, context) => {

    const rules = conditions.rules ?? [];


    if (rules.length === 0) {

        return true;

    }


    const results = rules.map(condition =>

        evaluateCondition(condition, context)

    );


    return conditions.match === 'any'

        ? results.some(Boolean)

        : results.every(Boolean);

};


// ============================================================
// SERVICE
// ============================================================

export const createAutomationRulesService = ({

    db = pool

} = {}) => {


    // ========================================================
    // 1. CREATE RULE
    // ========================================================

    const createRule = async ({

        organizationId,

        role,

        memberId,

        ruleName,

        description = null,

        triggerEvent,

        conditions = {
            match: 'all',
            rules: []
        },

        actions,

        priority = 100,

        stopOnMatch = false

    }) => {

        validateContext({
            organizationId,
            role
        });


        if (
            typeof ruleName !== 'string' ||
            ruleName.trim().length < 2 ||
            ruleName.trim().length > 120
        ) {

            throw createError(
                'Rule name must contain between 2 and 120 characters.',
                400
            );

        }


        if (
            description !== null &&
            (
                typeof description !== 'string' ||
                description.length > 2000
            )
        ) {

            throw createError(
                'Description cannot exceed 2000 characters.',
                400
            );

        }


        validateTrigger(triggerEvent);

        validateConditions(conditions);

        validateActions(actions);


        const safePriority = Number(priority);


        if (
            !Number.isInteger(safePriority) ||
            safePriority < 1 ||
            safePriority > 1000
        ) {

            throw createError(
                'Priority must be an integer between 1 and 1000.',
                400
            );

        }


        if (typeof stopOnMatch !== 'boolean') {

            throw createError(
                'stopOnMatch must be a boolean.',
                400
            );

        }


        const result = await db.query(

            `

                INSERT INTO public.automation_rules (

                    organization_id,

                    rule_name,

                    description,

                    trigger_event,

                    conditions,

                    actions,

                    priority,

                    stop_on_match,

                    created_by_member_id,

                    updated_by_member_id

                )

                VALUES (

                    $1, $2, $3, $4,

                    $5::JSONB,

                    $6::JSONB,

                    $7, $8, $9, $9

                )

                RETURNING *;

            `,

            [

                organizationId,

                ruleName.trim(),

                description,

                triggerEvent,

                JSON.stringify(conditions),

                JSON.stringify(actions),

                safePriority,

                stopOnMatch,

                memberId

            ]

        );


        return {

            success: true,

            rule: result.rows[0]

        };

    };


    // ========================================================
    // 2. LIST RULES
    // ========================================================

    const getRules = async ({

        organizationId,

        role,

        page = 1,

        limit = 20,

        triggerEvent,

        enabled

    }) => {

        validateContext({
            organizationId,
            role
        });


        const safePage = Math.max(
            1,
            Number.parseInt(page, 10) || 1
        );

        const safeLimit = Math.min(
            100,
            Math.max(
                1,
                Number.parseInt(limit, 10) || 20
            )
        );


        if (triggerEvent) {

            validateTrigger(triggerEvent);

        }


        if (
            enabled !== undefined &&
            typeof enabled !== 'boolean'
        ) {

            throw createError(
                'Enabled filter must be a boolean.',
                400
            );

        }


        const conditions = [
            'organization_id = $1'
        ];

        const params = [
            organizationId
        ];


        if (triggerEvent) {

            params.push(triggerEvent);

            conditions.push(
                `trigger_event = $${params.length}`
            );

        }


        if (enabled !== undefined) {

            params.push(enabled);

            conditions.push(
                `is_enabled = $${params.length}`
            );

        }


        const whereClause = conditions.join(' AND ');


        const offset = (safePage - 1) * safeLimit;


        const [rulesResult, countResult] = await Promise.all([

            db.query(

                `

                    SELECT *

                    FROM public.automation_rules

                    WHERE ${whereClause}

                    ORDER BY priority ASC, created_at DESC

                    LIMIT $${params.length + 1}

                    OFFSET $${params.length + 2};

                `,

                [

                    ...params,

                    safeLimit,

                    offset

                ]

            ),


            db.query(

                `

                    SELECT COUNT(*)::INTEGER AS total

                    FROM public.automation_rules

                    WHERE ${whereClause};

                `,

                params

            )

        ]);


        const total = Number(
            countResult.rows[0].total
        );


        return {

            rules: rulesResult.rows,

            pagination: {

                page: safePage,

                limit: safeLimit,

                total,

                totalPages: Math.ceil(
                    total / safeLimit
                )

            }

        };

    };


    // ========================================================
    // 3. GET SINGLE RULE
    // ========================================================

    const getRule = async ({

        organizationId,

        role,

        ruleId

    }) => {

        validateContext({
            organizationId,
            role
        });

        validateRuleId(ruleId);


        const result = await db.query(

            `

                SELECT *

                FROM public.automation_rules

                WHERE organization_id = $1

                  AND id = $2;

            `,

            [

                organizationId,

                ruleId

            ]

        );


        if (!result.rowCount) {

            throw createError(
                'Automation rule not found.',
                404
            );

        }


        return result.rows[0];

    };


    // ========================================================
    // 4. UPDATE RULE
    // ========================================================

    const updateRule = async ({

        organizationId,

        role,

        memberId,

        ruleId,

        updates

    }) => {

        validateContext({
            organizationId,
            role
        });

        validateRuleId(ruleId);


        if (
            !updates ||
            typeof updates !== 'object' ||
            Array.isArray(updates)
        ) {

            throw createError(
                'Updates must be an object.',
                400
            );

        }


        const allowedKeys = [

            'ruleName',

            'description',

            'triggerEvent',

            'conditions',

            'actions',

            'priority',

            'stopOnMatch',

            'isEnabled'

        ];


        const unknownKeys = Object.keys(updates).filter(

            key => !allowedKeys.includes(key)

        );


        if (unknownKeys.length > 0) {

            throw createError(
                `Unsupported update fields: ${unknownKeys.join(', ')}`,
                400
            );

        }


        const columns = {

            ruleName: 'rule_name',

            description: 'description',

            triggerEvent: 'trigger_event',

            conditions: 'conditions',

            actions: 'actions',

            priority: 'priority',

            stopOnMatch: 'stop_on_match',

            isEnabled: 'is_enabled'

        };


        const assignments = [];

        const params = [

            organizationId,

            ruleId

        ];


        for (const [key, value] of Object.entries(updates)) {

            if (key === 'ruleName') {

                if (
                    typeof value !== 'string' ||
                    value.trim().length < 2 ||
                    value.trim().length > 120
                ) {

                    throw createError(
                        'Rule name must contain between 2 and 120 characters.',
                        400
                    );

                }

                params.push(value.trim());

            } else if (key === 'description') {

                if (
                    value !== null &&
                    (
                        typeof value !== 'string' ||
                        value.length > 2000
                    )
                ) {

                    throw createError(
                        'Description cannot exceed 2000 characters.',
                        400
                    );

                }

                params.push(value);

            } else if (key === 'triggerEvent') {

                validateTrigger(value);

                params.push(value);

            } else if (key === 'conditions') {

                validateConditions(value);

                params.push(JSON.stringify(value));

            } else if (key === 'actions') {

                validateActions(value);

                params.push(JSON.stringify(value));

            } else if (key === 'priority') {

                if (
                    !Number.isInteger(value) ||
                    value < 1 ||
                    value > 1000
                ) {

                    throw createError(
                        'Priority must be between 1 and 1000.',
                        400
                    );

                }

                params.push(value);

            } else if (
                key === 'stopOnMatch' ||
                key === 'isEnabled'
            ) {

                if (typeof value !== 'boolean') {

                    throw createError(
                        `${key} must be a boolean.`,
                        400
                    );

                }

                params.push(value);

            } else {

                throw createError(
                    `Unsupported update field: ${key}`,
                    400
                );

            }


            const placeholder = `$${params.length}`;

            const column = columns[key];

            const cast = ['conditions', 'actions'].includes(key)
                ? '::JSONB'
                : '';


            assignments.push(
                `${column} = ${placeholder}${cast}`
            );

        }


        if (assignments.length === 0) {

            throw createError(
                'At least one valid update field is required.',
                400
            );

        }


        assignments.push('version = version + 1');

        assignments.push('updated_at = NOW()');

        assignments.push(
            `updated_by_member_id = $${params.push(memberId)}`
        );


        const result = await db.query(

            `

                UPDATE public.automation_rules

                SET ${assignments.join(', ')}

                WHERE organization_id = $1

                  AND id = $2

                RETURNING *;

            `,

            params

        );


        if (!result.rowCount) {

            throw createError(
                'Automation rule not found.',
                404
            );

        }


        return {

            success: true,

            rule: result.rows[0]

        };

    };


    // ========================================================
    // 5. ENABLE / DISABLE RULE
    // ========================================================

    const setRuleEnabled = async ({

        organizationId,

        role,

        memberId,

        ruleId,

        enabled

    }) => {

        validateContext({
            organizationId,
            role
        });

        validateRuleId(ruleId);


        if (typeof enabled !== 'boolean') {

            throw createError(
                'Enabled must be a boolean.',
                400
            );

        }


        const result = await db.query(

            `

                UPDATE public.automation_rules

                SET

                    is_enabled = $3,

                    version = version + 1,

                    updated_by_member_id = $4,

                    updated_at = NOW()

                WHERE organization_id = $1

                  AND id = $2

                RETURNING *;

            `,

            [

                organizationId,

                ruleId,

                enabled,

                memberId

            ]

        );


        if (!result.rowCount) {

            throw createError(
                'Automation rule not found.',
                404
            );

        }


        return {

            success: true,

            rule: result.rows[0]

        };

    };


    // ========================================================
    // 6. DELETE RULE
    // ========================================================

    const deleteRule = async ({

        organizationId,

        role,

        ruleId

    }) => {

        validateContext({
            organizationId,
            role
        });

        validateRuleId(ruleId);


        const result = await db.query(

            `

                DELETE FROM public.automation_rules

                WHERE organization_id = $1

                  AND id = $2

                RETURNING id, rule_name;

            `,

            [

                organizationId,

                ruleId

            ]

        );


        if (!result.rowCount) {

            throw createError(
                'Automation rule not found.',
                404
            );

        }


        return {

            success: true,

            deletedRule: result.rows[0]

        };

    };


    // ========================================================
    // 7. PREVIEW RULE MATCHING
    // ========================================================

    const previewRules = async ({

        organizationId,

        role,

        triggerEvent,

        context

    }) => {

        validateContext({
            organizationId,
            role
        });

        validateTrigger(triggerEvent);


        if (
            !context ||
            typeof context !== 'object' ||
            Array.isArray(context)
        ) {

            throw createError(
                'Evaluation context must be an object.',
                400
            );

        }


        const allowedContextKeys = new Set(
            ALLOWED_FIELDS
        );


        const safeContext = {};


        for (const [key, value] of Object.entries(context)) {

            if (allowedContextKeys.has(key)) {

                safeContext[key] = value;

            }

        }


        const result = await db.query(

            `

                SELECT

                    id,

                    rule_name,

                    trigger_event,

                    conditions,

                    actions,

                    priority,

                    stop_on_match

                FROM public.automation_rules

                WHERE organization_id = $1

                  AND trigger_event = $2

                  AND is_enabled = TRUE

                ORDER BY priority ASC, created_at ASC;

            `,

            [

                organizationId,

                triggerEvent

            ]

        );


        const matchedRules = [];

        const evaluatedRules = [];


        for (const rule of result.rows) {

            const matched = evaluateConditions(

                rule.conditions,

                safeContext

            );


            evaluatedRules.push({

                ruleId: rule.id,

                ruleName: rule.rule_name,

                matched

            });


            if (matched) {

                matchedRules.push({

                    ruleId: rule.id,

                    ruleName: rule.rule_name,

                    priority: rule.priority,

                    actions: rule.actions

                });


                if (rule.stop_on_match) {

                    break;

                }

            }

        }


        return {

            triggerEvent,

            evaluatedCount: evaluatedRules.length,

            matchedCount: matchedRules.length,

            evaluatedRules,

            matchedRules,

            executionPerformed: false

        };

    };


    return {

        createRule,

        getRules,

        getRule,

        updateRule,

        setRuleEnabled,

        deleteRule,

        previewRules

    };

};


// ============================================================
// PRODUCTION SERVICE
// ============================================================

const defaultService =
    createAutomationRulesService();


export const createAutomationRule =
    defaultService.createRule;


export const getAutomationRules =
    defaultService.getRules;


export const getAutomationRule =
    defaultService.getRule;


export const updateAutomationRule =
    defaultService.updateRule;


export const setAutomationRuleEnabled =
    defaultService.setRuleEnabled;


export const deleteAutomationRule =
    defaultService.deleteRule;


export const previewAutomationRules =
    defaultService.previewRules;