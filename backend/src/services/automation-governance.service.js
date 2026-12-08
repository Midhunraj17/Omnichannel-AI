import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = ['owner', 'admin'];

const VALID_TRIGGERS = [
    'ticket_created',
    'ticket_updated',
    'ticket_status_changed',
    'ticket_priority_changed',
    'ticket_assigned',
    'ticket_escalated',
    'feedback_received'
];

const VALID_ACTIONS = [
    'set_priority',
    'set_status',
    'assign_agent',
    'assign_team',
    'add_tag',
    'add_internal_note',
    'escalate_ticket',
    'send_notification'
];

const VALID_AUDIT_EVENTS = [
    'execution_allowed',
    'execution_blocked',
    'execution_completed',
    'execution_failed',
    'policy_created',
    'policy_updated',
    'security_violation',
    'rate_limit_exceeded'
];

const createError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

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
            'Only organization owners and administrators can manage automation governance.',
            403
        );
    }
};

const validatePolicy = ({
    allowedTriggers,
    blockedActions,
    maxExecutionsPerMinute,
    maxExecutionsPerHour,
    maxActionsPerExecution
}) => {
    if (
        allowedTriggers !== undefined &&
        (
            !Array.isArray(allowedTriggers) ||
            allowedTriggers.some(
                trigger => !VALID_TRIGGERS.includes(trigger)
            )
        )
    ) {
        throw createError(
            'Invalid allowed automation triggers.',
            400
        );
    }

    if (
        blockedActions !== undefined &&
        (
            !Array.isArray(blockedActions) ||
            blockedActions.some(
                action => !VALID_ACTIONS.includes(action)
            )
        )
    ) {
        throw createError(
            'Invalid blocked automation actions.',
            400
        );
    }

    const limits = [
        {
            value: maxExecutionsPerMinute,
            min: 1,
            max: 10000,
            name: 'maxExecutionsPerMinute'
        },
        {
            value: maxExecutionsPerHour,
            min: 1,
            max: 100000,
            name: 'maxExecutionsPerHour'
        },
        {
            value: maxActionsPerExecution,
            min: 1,
            max: 20,
            name: 'maxActionsPerExecution'
        }
    ];

    for (const limit of limits) {
        if (
            limit.value !== undefined &&
            (
                !Number.isInteger(limit.value) ||
                limit.value < limit.min ||
                limit.value > limit.max
            )
        ) {
            throw createError(
                `${limit.name} must be between ${limit.min} and ${limit.max}.`,
                400
            );
        }
    }
};

export const createAutomationGovernanceService = ({
    db = pool
} = {}) => {

    // ========================================================
    // GET GOVERNANCE POLICY
    // ========================================================

    const getPolicy = async ({
        organizationId,
        memberId,
        role
    }) => {
        validateContext({
            organizationId,
            memberId,
            role
        });

        const result = await db.query(
            `
                SELECT *
                FROM public.automation_governance_policies
                WHERE organization_id = $1;
            `,
            [organizationId]
        );

        if (result.rows.length > 0) {
            return result.rows[0];
        }

        return {
            organization_id: organizationId,
            workflow_enabled: true,
            allowed_triggers: VALID_TRIGGERS,
            max_executions_per_minute: 60,
            max_executions_per_hour: 1000,
            max_actions_per_execution: 20,
            blocked_actions: []
        };
    };

    // ========================================================
    // UPDATE GOVERNANCE POLICY
    // ========================================================

    const updatePolicy = async ({
        organizationId,
        memberId,
        role,
        workflowEnabled,
        allowedTriggers,
        blockedActions,
        maxExecutionsPerMinute,
        maxExecutionsPerHour,
        maxActionsPerExecution
    }) => {
        validateContext({
            organizationId,
            memberId,
            role
        });

        validatePolicy({
            allowedTriggers,
            blockedActions,
            maxExecutionsPerMinute,
            maxExecutionsPerHour,
            maxActionsPerExecution
        });

        const result = await db.query(
            `
                INSERT INTO public.automation_governance_policies (
                    organization_id,
                    workflow_enabled,
                    allowed_triggers,
                    blocked_actions,
                    max_executions_per_minute,
                    max_executions_per_hour,
                    max_actions_per_execution,
                    updated_by_member_id,
                    updated_at
                )
                VALUES (
                    $1,
                    COALESCE($2, TRUE),
                    COALESCE($3::TEXT[], ARRAY[
                        'ticket_created',
                        'ticket_updated',
                        'ticket_status_changed',
                        'ticket_priority_changed',
                        'ticket_assigned',
                        'ticket_escalated',
                        'feedback_received'
                    ]::TEXT[]),
                    COALESCE($4::TEXT[], ARRAY[]::TEXT[]),
                    COALESCE($5, 60),
                    COALESCE($6, 1000),
                    COALESCE($7, 20),
                    $8,
                    NOW()
                )
                ON CONFLICT (organization_id)
                DO UPDATE SET
                    workflow_enabled =
                        COALESCE($2, automation_governance_policies.workflow_enabled),

                    allowed_triggers =
                        COALESCE($3::TEXT[], automation_governance_policies.allowed_triggers),

                    blocked_actions =
                        COALESCE($4::TEXT[], automation_governance_policies.blocked_actions),

                    max_executions_per_minute =
                        COALESCE($5, automation_governance_policies.max_executions_per_minute),

                    max_executions_per_hour =
                        COALESCE($6, automation_governance_policies.max_executions_per_hour),

                    max_actions_per_execution =
                        COALESCE($7, automation_governance_policies.max_actions_per_execution),

                    updated_by_member_id = $8,

                    updated_at = NOW()

                RETURNING *;
            `,
            [
                organizationId,
                workflowEnabled ?? null,
                allowedTriggers ?? null,
                blockedActions ?? null,
                maxExecutionsPerMinute ?? null,
                maxExecutionsPerHour ?? null,
                maxActionsPerExecution ?? null,
                memberId
            ]
        );

        await recordAudit({
            organizationId,
            memberId,
            eventType: 'policy_updated',
            executionStatus: 'recorded',
            details: {
                updatedFields: [
                    'workflowEnabled',
                    'allowedTriggers',
                    'blockedActions',
                    'maxExecutionsPerMinute',
                    'maxExecutionsPerHour',
                    'maxActionsPerExecution'
                ].filter(key => ({
                    workflowEnabled,
                    allowedTriggers,
                    blockedActions,
                    maxExecutionsPerMinute,
                    maxExecutionsPerHour,
                    maxActionsPerExecution
                })[key] !== undefined)
            }
        });

        return result.rows[0];
    };

    // ========================================================
    // AUDIT LOGGER
    // ========================================================

    const recordAudit = async ({
        organizationId,
        memberId = null,
        ticketId = null,
        ruleId = null,
        eventKey = null,
        eventType,
        triggerEvent = null,
        executionStatus = 'recorded',
        actionType = null,
        details = {},
        ipAddress = null,
        userAgent = null
    }) => {
        if (!UUID_REGEX.test(organizationId ?? '')) {
            throw createError('Invalid organization ID.', 400);
        }

        if (!VALID_AUDIT_EVENTS.includes(eventType)) {
            throw createError('Invalid audit event type.', 400);
        }

        const result = await db.query(
            `
                INSERT INTO public.automation_governance_audit_logs (
                    organization_id,
                    member_id,
                    ticket_id,
                    rule_id,
                    event_key,
                    event_type,
                    trigger_event,
                    execution_status,
                    action_type,
                    details,
                    ip_address,
                    user_agent
                )
                VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10::JSONB, $11, $12
                )
                RETURNING id, event_type, created_at;
            `,
            [
                organizationId,
                memberId,
                ticketId,
                ruleId,
                eventKey,
                eventType,
                triggerEvent,
                executionStatus,
                actionType,
                JSON.stringify(details),
                ipAddress,
                userAgent
            ]
        );

        return result.rows[0];
    };

    // ========================================================
    // EXECUTION GOVERNANCE GUARD
    // ========================================================

    const authorizeExecution = async ({
        organizationId,
        memberId,
        role,
        ticketId,
        triggerEvent,
        eventKey,
        ipAddress,
        userAgent
    }) => {
        validateContext({
            organizationId,
            memberId,
            role
        });

        if (!UUID_REGEX.test(ticketId ?? '')) {
            throw createError('Invalid ticket ID.', 400);
        }

        if (!VALID_TRIGGERS.includes(triggerEvent)) {
            throw createError('Unsupported automation trigger.', 400);
        }

        const client = await db.connect();

        try {
            await client.query('BEGIN');

            // Serialize governance checks per organization.
            await client.query(
                `
                    SELECT pg_advisory_xact_lock(
                        hashtext($1),
                        hashtext('automation-governance')
                    );
                `,
                [organizationId]
            );

            const policyResult = await client.query(
                `
                    SELECT *
                    FROM public.automation_governance_policies
                    WHERE organization_id = $1
                    FOR UPDATE;
                `,
                [organizationId]
            );

            const policy = policyResult.rows[0] ?? {
                workflow_enabled: true,
                allowed_triggers: VALID_TRIGGERS,
                blocked_actions: [],
                max_executions_per_minute: 60,
                max_executions_per_hour: 1000,
                max_actions_per_execution: 20
            };

            const block = async (
                message,
                eventType = 'execution_blocked'
            ) => {
                await client.query(
                    `
                        INSERT INTO public.automation_governance_audit_logs (
                            organization_id,
                            member_id,
                            ticket_id,
                            event_key,
                            event_type,
                            trigger_event,
                            execution_status,
                            details,
                            ip_address,
                            user_agent
                        )
                        VALUES (
                            $1, $2, $3, $4, $5, $6,
                            'blocked', $7::JSONB, $8, $9
                        );
                    `,
                    [
                        organizationId,
                        memberId,
                        ticketId,
                        eventKey ?? null,
                        eventType,
                        triggerEvent,
                        JSON.stringify({ reason: message }),
                        ipAddress ?? null,
                        userAgent ?? null
                    ]
                );

                await client.query('COMMIT');

                throw createError(message, 403);
            };

            if (!policy.workflow_enabled) {
                await block(
                    'Automation workflows are disabled for this organization.'
                );
            }

            if (!policy.allowed_triggers.includes(triggerEvent)) {
                await block(
                    'This automation trigger is not allowed by organization policy.'
                );
            }

            const ticketResult = await client.query(
                `
                    SELECT id
                    FROM public.tickets
                    WHERE id = $1
                      AND organization_id = $2;
                `,
                [ticketId, organizationId]
            );

            if (!ticketResult.rowCount) {
                await block('Ticket not found.', 'security_violation');
            }

            const rateResult = await client.query(
                `
                    SELECT
                        COUNT(*) FILTER (
                            WHERE created_at >= NOW() - INTERVAL '1 minute'
                        )::INTEGER AS minute_count,

                        COUNT(*) FILTER (
                            WHERE created_at >= NOW() - INTERVAL '1 hour'
                        )::INTEGER AS hour_count

                    FROM public.automation_workflow_executions

                    WHERE organization_id = $1

                      AND created_at >= NOW() - INTERVAL '1 hour';
                `,
                [organizationId]
            );

            const minuteCount = Number(
                rateResult.rows[0]?.minute_count ?? 0
            );

            const hourCount = Number(
                rateResult.rows[0]?.hour_count ?? 0
            );

            if (
                minuteCount >= policy.max_executions_per_minute ||
                hourCount >= policy.max_executions_per_hour
            ) {
                await block(
                    'Organization automation execution rate limit exceeded.',
                    'rate_limit_exceeded'
                );
            }

            const actionResult = await client.query(
                `
                    SELECT
                        COALESCE(
                            SUM(jsonb_array_length(actions)),
                            0
                        )::INTEGER AS action_count,

                        COALESCE(
                            ARRAY(
                                SELECT DISTINCT action->>'type'
                                FROM public.automation_rules ar,
                                     jsonb_array_elements(ar.actions) action
                                WHERE ar.organization_id = $1
                                  AND ar.is_enabled = TRUE
                                  AND ar.trigger_event = $2
                            ),
                            ARRAY[]::TEXT[]
                        ) AS action_types

                    FROM public.automation_rules

                    WHERE organization_id = $1
                      AND is_enabled = TRUE
                      AND trigger_event = $2;
                `,
                [organizationId, triggerEvent]
            );

            const actionCount = Number(
                actionResult.rows[0]?.action_count ?? 0
            );

            const actionTypes =
                actionResult.rows[0]?.action_types ?? [];

            if (
                actionCount > policy.max_actions_per_execution
            ) {
                await block(
                    'The workflow exceeds the maximum permitted action count.'
                );
            }

            const blockedAction = actionTypes.find(
                action => policy.blocked_actions.includes(action)
            );

            if (blockedAction) {
                await block(
                    `Automation action "${blockedAction}" is blocked by organization policy.`,
                    'security_violation'
                );
            }

            await client.query(
                `
                    INSERT INTO public.automation_governance_audit_logs (
                        organization_id,
                        member_id,
                        ticket_id,
                        event_key,
                        event_type,
                        trigger_event,
                        execution_status,
                        details,
                        ip_address,
                        user_agent
                    )
                    VALUES (
                        $1, $2, $3, $4,
                        'execution_allowed',
                        $5,
                        'allowed',
                        $6::JSONB,
                        $7,
                        $8
                    );
                `,
                [
                    organizationId,
                    memberId,
                    ticketId,
                    eventKey ?? null,
                    triggerEvent,
                    JSON.stringify({
                        minuteCount,
                        hourCount,
                        actionCount
                    }),
                    ipAddress ?? null,
                    userAgent ?? null
                ]
            );

            await client.query('COMMIT');

            return {
                allowed: true,
                minuteCount,
                hourCount,
                actionCount
            };

        } catch (error) {
            try {
                await client.query('ROLLBACK');
            } catch {
                // Transaction may already have been committed.
            }

            throw error;

        } finally {
            client.release();
        }
    };

    // ========================================================
    // AUDIT HISTORY
    // ========================================================

    const getAuditHistory = async ({
        organizationId,
        memberId,
        role,
        eventType,
        page = 1,
        limit = 20
    }) => {
        validateContext({
            organizationId,
            memberId,
            role
        });

        if (
            eventType &&
            !VALID_AUDIT_EVENTS.includes(eventType)
        ) {
            throw createError('Invalid audit event filter.', 400);
        }

        const safePage = Math.max(
            1,
            Number.parseInt(page, 10) || 1
        );

        const safeLimit = Math.min(
            100,
            Math.max(1, Number.parseInt(limit, 10) || 20)
        );

        const params = [organizationId];

        let where = 'WHERE organization_id = $1';

        if (eventType) {
            params.push(eventType);
            where += ` AND event_type = $${params.length}`;
        }

        const countResult = await db.query(
            `
                SELECT COUNT(*)::INTEGER AS total
                FROM public.automation_governance_audit_logs
                ${where};
            `,
            params
        );

        const result = await db.query(
            `
                SELECT *
                FROM public.automation_governance_audit_logs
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
            countResult.rows[0]?.total ?? 0
        );

        return {
            logs: result.rows,
            pagination: {
                page: safePage,
                limit: safeLimit,
                total,
                totalPages: Math.ceil(total / safeLimit)
            }
        };
    };

    return {
        getPolicy,
        updatePolicy,
        authorizeExecution,
        recordAudit,
        getAuditHistory
    };
};

const defaultService =
    createAutomationGovernanceService();

export const getAutomationGovernancePolicy =
    defaultService.getPolicy;

export const updateAutomationGovernancePolicy =
    defaultService.updatePolicy;

export const authorizeAutomationExecution =
    defaultService.authorizeExecution;

export const recordAutomationGovernanceAudit =
    defaultService.recordAudit;

export const getAutomationGovernanceAuditHistory =
    defaultService.getAuditHistory;