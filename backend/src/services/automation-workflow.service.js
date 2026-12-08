import { randomUUID } from 'node:crypto';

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


const VALID_STATUSES = [
    'open',
    'in_progress',
    'pending',
    'resolved',
    'closed'
];


const VALID_PRIORITIES = [
    'low',
    'medium',
    'high',
    'urgent'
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
    memberId,
    role
}) => {

    if (
        !UUID_REGEX.test(organizationId ?? '') ||
        !UUID_REGEX.test(memberId ?? '')
    ) {

        throw createError(
            'Invalid organization authorization context.',
            403
        );

    }


    if (!VALID_ROLES.includes(role)) {

        throw createError(
            'Only organization owners and administrators can execute automation workflows.',
            403
        );

    }

};


const validateTicketId = ticketId => {

    if (!UUID_REGEX.test(ticketId ?? '')) {

        throw createError(
            'Invalid ticket ID.',
            400
        );

    }

};


const validateTrigger = triggerEvent => {

    if (!VALID_TRIGGERS.includes(triggerEvent)) {

        throw createError(
            'Unsupported automation trigger.',
            400
        );

    }

};


// ============================================================
// CONDITION ENGINE
// ============================================================

const evaluateCondition = (
    condition,
    context
) => {

    const actual = context[condition.field];

    const expected = condition.value;


    switch (condition.operator) {

        case 'exists':

            return expected === true

                ? actual !== undefined && actual !== null

                : actual === undefined || actual === null;


        case 'eq':

            return actual === expected;


        case 'neq':

            return actual !== expected;


        case 'in':

            return Array.isArray(expected) &&
                expected.includes(actual);


        case 'not_in':

            return Array.isArray(expected) &&
                !expected.includes(actual);


        case 'contains':

            if (Array.isArray(actual)) {

                return actual.includes(expected);

            }

            if (typeof actual === 'string') {

                return actual.includes(
                    String(expected)
                );

            }

            return false;


        case 'gt':

            return typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual > expected;


        case 'gte':

            return typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual >= expected;


        case 'lt':

            return typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual < expected;


        case 'lte':

            return typeof actual === 'number' &&
                typeof expected === 'number' &&
                actual <= expected;


        default:

            return false;

    }

};


const evaluateConditions = (
    conditions,
    context
) => {

    const rules = conditions?.rules ?? [];


    if (rules.length === 0) {

        return true;

    }


    const results = rules.map(condition =>

        evaluateCondition(
            condition,
            context
        )

    );


    return conditions.match === 'any'

        ? results.some(Boolean)

        : results.every(Boolean);

};


// ============================================================
// SAFE CONTEXT BUILDER
// ============================================================

const buildExecutionContext = (
    ticket,
    suppliedContext = {}
) => {

    const allowedFields = [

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


    const context = {};


    for (const field of allowedFields) {

        if (
            Object.prototype.hasOwnProperty.call(
                ticket,
                field
            )
        ) {

            context[field] = ticket[field];

        }

    }


    for (const field of allowedFields) {

        if (
            Object.prototype.hasOwnProperty.call(
                suppliedContext,
                field
            )
        ) {

            context[field] = suppliedContext[field];

        }

    }


    return context;

};


// ============================================================
// ACTION EXECUTION
// ============================================================

const executeAction = async ({
    client,
    action,
    organizationId,
    ticketId,
    memberId,
    ruleId
}) => {

    const config = action.config ?? {};


    // --------------------------------------------------------
    // SET PRIORITY
    // --------------------------------------------------------

    if (action.type === 'set_priority') {

        if (!VALID_PRIORITIES.includes(config.priority)) {

            throw createError(
                'Invalid ticket priority for automation.',
                400
            );

        }


        const result = await client.query(

            `

                UPDATE public.tickets

                SET

                    priority = $1,

                    updated_at = NOW()

                WHERE id = $2

                  AND organization_id = $3

                RETURNING id, priority;

            `,

            [

                config.priority,

                ticketId,

                organizationId

            ]

        );


        if (!result.rowCount) {

            throw createError(
                'Ticket not found.',
                404
            );

        }


        return {

            type: action.type,

            success: true,

            result: result.rows[0]

        };

    }


    // --------------------------------------------------------
    // SET STATUS
    // --------------------------------------------------------

    if (action.type === 'set_status') {

        if (!VALID_STATUSES.includes(config.status)) {

            throw createError(
                'Invalid ticket status for automation.',
                400
            );

        }


        const result = await client.query(

            `

                UPDATE public.tickets

                SET

                    status = $1,

                    updated_at = NOW(),

                    resolved_at = CASE

                        WHEN $1 = 'resolved'
                            THEN NOW()

                        WHEN $1 = 'open'
                            THEN NULL

                        ELSE resolved_at

                    END

                WHERE id = $2

                  AND organization_id = $3

                RETURNING id, status;

            `,

            [

                config.status,

                ticketId,

                organizationId

            ]

        );


        if (!result.rowCount) {

            throw createError(
                'Ticket not found.',
                404
            );

        }


        return {

            type: action.type,

            success: true,

            result: result.rows[0]

        };

    }


    // --------------------------------------------------------
    // ASSIGN AGENT
    // --------------------------------------------------------

    if (action.type === 'assign_agent') {

        if (!UUID_REGEX.test(config.agentId ?? '')) {

            throw createError(
                'Invalid support agent ID.',
                400
            );

        }


        const agentResult = await client.query(

            `

                SELECT sa.id

                FROM public.support_agents sa

                INNER JOIN public.organization_members om

                    ON om.id = sa.organization_member_id

                WHERE sa.id = $1

                  AND sa.organization_id = $2

                  AND om.organization_id = $2

                  AND om.status = 'active'

                  AND om.role = 'support_agent'

                FOR UPDATE OF sa;

            `,

            [

                config.agentId,

                organizationId

            ]

        );


        if (!agentResult.rowCount) {

            throw createError(
                'The selected agent does not belong to this organization or is inactive.',
                400
            );

        }


        await client.query(

            `

                UPDATE public.tickets

                SET

                    assigned_agent_id = $1,

                    updated_at = NOW()

                WHERE id = $2

                  AND organization_id = $3;

            `,

            [

                config.agentId,

                ticketId,

                organizationId

            ]

        );


        await client.query(

            `

                INSERT INTO public.ticket_assignments (

                    ticket_id,

                    support_agent_id,

                    assigned_by_member_id

                )

                VALUES ($1, $2, $3);

            `,

            [

                ticketId,

                config.agentId,

                memberId

            ]

        );


        return {

            type: action.type,

            success: true,

            agentId: config.agentId

        };

    }


    // --------------------------------------------------------
    // ASSIGN TEAM
    // --------------------------------------------------------

    if (action.type === 'assign_team') {

        const teamResult = await client.query(

            `

                INSERT INTO public.organization_teams (

                    organization_id,

                    team_name

                )

                VALUES ($1, $2)

                ON CONFLICT (
                    organization_id,
                    team_name
                )

                DO UPDATE SET
                    team_name = EXCLUDED.team_name

                RETURNING id, team_name;

            `,

            [

                organizationId,

                config.team.trim()

            ]

        );


        const team = teamResult.rows[0];


        await client.query(

            `

                INSERT INTO public.ticket_team_assignments (

                    organization_id,

                    ticket_id,

                    team_id,

                    assigned_by_member_id

                )

                VALUES ($1, $2, $3, $4)

                ON CONFLICT (
                    organization_id,
                    ticket_id
                )

                DO UPDATE SET

                    team_id = EXCLUDED.team_id,

                    assigned_by_member_id =
                        EXCLUDED.assigned_by_member_id,

                    assigned_at = NOW();

            `,

            [

                organizationId,

                ticketId,

                team.id,

                memberId

            ]

        );


        return {

            type: action.type,

            success: true,

            team

        };

    }


    // --------------------------------------------------------
    // ADD TAG
    // --------------------------------------------------------

    if (action.type === 'add_tag') {

        const tagResult = await client.query(

            `

                INSERT INTO public.ticket_tags (

                    organization_id,

                    tag_name

                )

                VALUES ($1, $2)

                ON CONFLICT (
                    organization_id,
                    tag_name
                )

                DO UPDATE SET
                    tag_name = EXCLUDED.tag_name

                RETURNING id, tag_name;

            `,

            [

                organizationId,

                config.tag.trim()

            ]

        );


        const tag = tagResult.rows[0];


        await client.query(

            `

                INSERT INTO public.ticket_tag_assignments (

                    organization_id,

                    ticket_id,

                    tag_id

                )

                VALUES ($1, $2, $3)

                ON CONFLICT (ticket_id, tag_id)

                DO NOTHING;

            `,

            [

                organizationId,

                ticketId,

                tag.id

            ]

        );


        return {

            type: action.type,

            success: true,

            tag

        };

    }


    // --------------------------------------------------------
    // ADD INTERNAL NOTE
    // --------------------------------------------------------

    if (action.type === 'add_internal_note') {

        await client.query(

            `

                INSERT INTO public.ticket_comments (

                    ticket_id,

                    author_member_id,

                    author_type,

                    body

                )

                VALUES ($1, $2, 'system', $3);

            `,

            [

                ticketId,

                memberId,

                config.text.trim()

            ]

        );


        return {

            type: action.type,

            success: true

        };

    }


    // --------------------------------------------------------
    // ESCALATE TICKET
    // --------------------------------------------------------

    if (action.type === 'escalate_ticket') {

        const result = await client.query(

            `

                UPDATE public.tickets

                SET

                    escalation_required = TRUE,

                    escalation_level = GREATEST(

                        COALESCE(escalation_level, 0),

                        1

                    ),

                    escalation_evaluated_at = NOW(),

                    updated_at = NOW()

                WHERE id = $1

                  AND organization_id = $2

                RETURNING id, escalation_level;

            `,

            [

                ticketId,

                organizationId

            ]

        );


        if (!result.rowCount) {

            throw createError(
                'Ticket not found.',
                404
            );

        }


        await client.query(

            `

                INSERT INTO public.ticket_comments (

                    ticket_id,

                    author_member_id,

                    author_type,

                    body

                )

                VALUES (

                    $1,

                    $2,

                    'system',

                    $3

                );

            `,

            [

                ticketId,

                memberId,

                JSON.stringify({

                    event: 'AUTOMATION_TICKET_ESCALATED',

                    escalation_level:
                        result.rows[0].escalation_level

                })

            ]

        );


        return {

            type: action.type,

            success: true,

            result: result.rows[0]

        };

    }


    // --------------------------------------------------------
    // SEND NOTIFICATION
    // --------------------------------------------------------

    if (action.type === 'send_notification') {

        const result = await client.query(

            `

                INSERT INTO public.automation_notifications (

                    organization_id,

                    ticket_id,

                    rule_id,

                    message

                )

                VALUES ($1, $2, $3, $4)

                RETURNING id, status;

            `,

            [

                organizationId,

                ticketId,

                ruleId,

                config.message.trim()

            ]

        );


        return {

            type: action.type,

            success: true,

            notification: result.rows[0],

            deliveryStatus: 'pending'

        };

    }


    throw createError(
        `Unsupported automation action: ${action.type}`,
        400
    );

};


// ============================================================
// WORKFLOW SERVICE FACTORY
// ============================================================

export const createAutomationWorkflowService = ({

    db = pool

} = {}) => {


    // ========================================================
    // EXECUTE WORKFLOW
    // ========================================================

    const executeWorkflow = async ({

        organizationId,

        memberId,

        role,

        ticketId,

        triggerEvent,

        eventKey,

        context: suppliedContext = {}

    }) => {

        validateContext({

            organizationId,

            memberId,

            role

        });


        validateTicketId(ticketId);

        validateTrigger(triggerEvent);


        const safeEventKey =
            eventKey ?? randomUUID();


        if (!UUID_REGEX.test(safeEventKey)) {

            throw createError(
                'Invalid workflow event key.',
                400
            );

        }


        if (
            !suppliedContext ||
            typeof suppliedContext !== 'object' ||
            Array.isArray(suppliedContext)
        ) {

            throw createError(
                'Workflow context must be an object.',
                400
            );

        }


        // ----------------------------------------------------
        // 1. LOAD ORGANIZATION TICKET
        // ----------------------------------------------------

        const ticketResult = await db.query(

            `

                SELECT *

                FROM public.tickets

                WHERE id = $1

                  AND organization_id = $2

                LIMIT 1;

            `,

            [

                ticketId,

                organizationId

            ]

        );


        if (!ticketResult.rowCount) {

            throw createError(
                'Ticket not found in this organization.',
                404
            );

        }


        const ticket = ticketResult.rows[0];


        const executionContext =
            buildExecutionContext(
                ticket,
                suppliedContext
            );


        // ----------------------------------------------------
        // 2. LOAD ENABLED RULES
        // ----------------------------------------------------

        const rulesResult = await db.query(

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

                ORDER BY

                    priority ASC,

                    created_at ASC;

            `,

            [

                organizationId,

                triggerEvent

            ]

        );


        const matchedRules = [];

        const evaluatedRules = [];


        for (const rule of rulesResult.rows) {

            const matched = evaluateConditions(

                rule.conditions,

                executionContext

            );


            evaluatedRules.push({

                ruleId: rule.id,

                ruleName: rule.rule_name,

                matched

            });


            if (matched) {

                matchedRules.push(rule);


                if (rule.stop_on_match) {

                    break;

                }

            }

        }


        // ----------------------------------------------------
        // 3. EXECUTE MATCHED RULES
        // ----------------------------------------------------

        const executions = [];


        for (const rule of matchedRules) {

            const client = await db.connect();


            let executionId = null;

            let actionResults = [];

            let executionStatus = 'completed';


            try {

                await client.query('BEGIN');


                // Event/rule idempotency check.

                const existing = await client.query(

                    `

                        SELECT id, status

                        FROM public.automation_workflow_executions

                        WHERE organization_id = $1

                          AND event_key = $2

                          AND rule_id = $3

                        LIMIT 1;

                    `,

                    [

                        organizationId,

                        safeEventKey,

                        rule.id

                    ]

                );


                if (existing.rowCount) {

                    await client.query('ROLLBACK');

                    executions.push({

                        ruleId: rule.id,

                        status: 'skipped',

                        reason: 'duplicate_event',

                        executionId: existing.rows[0].id

                    });

                    continue;

                }


                // Lock the ticket before performing actions.

                const lockedTicket = await client.query(

                    `

                        SELECT id

                        FROM public.tickets

                        WHERE id = $1

                          AND organization_id = $2

                        FOR UPDATE;

                    `,

                    [

                        ticketId,

                        organizationId

                    ]

                );


                if (!lockedTicket.rowCount) {

                    throw createError(
                        'Ticket no longer exists.',
                        404
                    );

                }


                const executionInsert = await client.query(

                    `

                        INSERT INTO public.automation_workflow_executions (

                            organization_id,

                            ticket_id,

                            rule_id,

                            trigger_event,

                            event_key,

                            status,

                            matched_context

                        )

                        VALUES (

                            $1, $2, $3, $4, $5,

                            'running',

                            $6::JSONB

                        )

                        RETURNING id;

                    `,

                    [

                        organizationId,

                        ticketId,

                        rule.id,

                        triggerEvent,

                        safeEventKey,

                        JSON.stringify(executionContext)

                    ]

                );


                executionId =
                    executionInsert.rows[0].id;


                // Execute actions in configured order.

                for (const action of rule.actions) {

                    const result = await executeAction({

                        client,

                        action,

                        organizationId,

                        ticketId,

                        memberId,

                        ruleId: rule.id

                    });


                    actionResults.push(result);

                }


                await client.query(

                    `

                        UPDATE public.automation_workflow_executions

                        SET

                            status = 'completed',

                            action_results = $1::JSONB,

                            completed_at = NOW()

                        WHERE id = $2

                          AND organization_id = $3;

                    `,

                    [

                        JSON.stringify(actionResults),

                        executionId,

                        organizationId

                    ]

                );


                await client.query(

                    `

                        UPDATE public.automation_rules

                        SET

                            evaluation_count = evaluation_count + 1,

                            match_count = match_count + 1,

                            last_evaluated_at = NOW()

                        WHERE id = $1

                          AND organization_id = $2;

                    `,

                    [

                        rule.id,

                        organizationId

                    ]

                );


                await client.query('COMMIT');


                executions.push({

                    executionId,

                    ruleId: rule.id,

                    ruleName: rule.rule_name,

                    status: 'completed',

                    actionResults

                });


            } catch (error) {

                await client.query('ROLLBACK');


                executionStatus = 'failed';


                // Persist failure separately so rollback
                // does not erase the failure record.

                const failureInsert = await db.query(

                    `

                        INSERT INTO public.automation_workflow_executions (

                            organization_id,

                            ticket_id,

                            rule_id,

                            trigger_event,

                            event_key,

                            status,

                            matched_context,

                            action_results,

                            error_message,

                            completed_at

                        )

                        VALUES (

                            $1, $2, $3, $4, $5,

                            'failed',

                            $6::JSONB,

                            $7::JSONB,

                            $8,

                            NOW()

                        )

                        ON CONFLICT (

                            organization_id,

                            event_key,

                            rule_id

                        )

                        DO UPDATE SET

                            status = 'failed',

                            error_message = EXCLUDED.error_message,

                            completed_at = NOW()

                        RETURNING id;

                    `,

                    [

                        organizationId,

                        ticketId,

                        rule.id,

                        triggerEvent,

                        safeEventKey,

                        JSON.stringify(executionContext),

                        JSON.stringify(actionResults),

                        error.message

                    ]

                );


                executions.push({

                    executionId:
                        failureInsert.rows[0].id,

                    ruleId: rule.id,

                    ruleName: rule.rule_name,

                    status: executionStatus,

                    error: error.message

                });


            } finally {

                client.release();

            }

        }


        return {

            success: executions.every(

                execution =>

                    execution.status === 'completed' ||

                    execution.status === 'skipped'

            ),

            organizationId,

            ticketId,

            triggerEvent,

            eventKey: safeEventKey,

            evaluatedCount: evaluatedRules.length,

            matchedCount: matchedRules.length,

            evaluatedRules,

            executions

        };

    };


    // ========================================================
    // EXECUTION HISTORY
    // ========================================================

    const getExecutionHistory = async ({

        organizationId,

        memberId,

        role,

        ticketId,

        page = 1,

        limit = 20

    }) => {

        validateContext({

            organizationId,

            memberId,

            role

        });


        if (ticketId) {

            validateTicketId(ticketId);

        }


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


        const params = [

            organizationId

        ];


        let where = `
            WHERE organization_id = $1
        `;


        if (ticketId) {

            params.push(ticketId);

            where += `
                AND ticket_id = $${params.length}
            `;

        }


        const countResult = await db.query(

            `

                SELECT COUNT(*)::INTEGER AS total

                FROM public.automation_workflow_executions

                ${where};

            `,

            params

        );


        const result = await db.query(

            `

                SELECT *

                FROM public.automation_workflow_executions

                ${where}

                ORDER BY created_at DESC

                LIMIT $${params.length + 1}

                OFFSET $${params.length + 2};

            `,

            [

                ...params,

                safeLimit,

                (safePage - 1) * safeLimit

            ]

        );


        const total = Number(
            countResult.rows[0].total
        );


        return {

            executions: result.rows,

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


    return {

        executeWorkflow,

        getExecutionHistory

    };

};


// ============================================================
// PRODUCTION SERVICE
// ============================================================

const defaultService =
    createAutomationWorkflowService();


export const executeAutomationWorkflow =
    defaultService.executeWorkflow;


export const getAutomationWorkflowHistory =
    defaultService.getExecutionHistory;