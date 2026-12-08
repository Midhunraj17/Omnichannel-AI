import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_PRIORITIES = [
    'low',
    'medium',
    'high',
    'urgent'
];

const MANAGER_ROLES = [
    'owner',
    'admin'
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

    if (
        !['owner', 'admin', 'support_agent'].includes(role)
    ) {
        throw createError(
            'Unauthorized ticket operation.',
            403
        );
    }
};

const validateTicketId = (ticketId) => {
    if (!UUID_REGEX.test(ticketId ?? '')) {
        throw createError('Invalid ticket ID.', 400);
    }
};

const validateManager = (role) => {
    if (!MANAGER_ROLES.includes(role)) {
        throw createError(
            'Only organization owners and admins can manage ticket assignments and priorities.',
            403
        );
    }
};

const validateReason = (reason) => {
    if (
        reason !== undefined &&
        reason !== null &&
        (
            typeof reason !== 'string' ||
            reason.trim().length > 1000
        )
    ) {
        throw createError(
            'Reason must not exceed 1000 characters.',
            400
        );
    }

    return reason?.trim() || null;
};

// ============================================================
// LIST ACTIVE ORGANIZATION AGENTS
// ============================================================

export const listAssignableAgents = async ({
    organizationId,
    memberId,
    role
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    validateManager(role);

    const result = await pool.query(
        `
            SELECT
                sa.id AS agent_id,
                sa.organization_member_id AS member_id,
                sa.availability_status,
                sa.skills,
                sa.max_active_tickets,

                om.role,
                om.status,

                (
                    SELECT COUNT(*)::INTEGER
                    FROM public.tickets t
                    WHERE t.assigned_agent_id = sa.id
                      AND t.organization_id = sa.organization_id
                      AND t.status IN (
                          'open',
                          'in_progress',
                          'pending'
                      )
                ) AS active_tickets

            FROM public.support_agents sa

            INNER JOIN public.organization_members om
                ON om.id = sa.organization_member_id

            WHERE sa.organization_id = $1
              AND om.organization_id = $1
              AND om.status = 'active'
              AND om.role = 'support_agent'

            ORDER BY
                CASE sa.availability_status
                    WHEN 'available' THEN 1
                    WHEN 'busy' THEN 2
                    ELSE 3
                END,
                om.created_at ASC;
        `,
        [organizationId]
    );

    return result.rows;
};

// ============================================================
// ASSIGN / REASSIGN / UNASSIGN TICKET
// ============================================================

export const assignTicket = async ({
    ticketId,
    organizationId,
    memberId,
    role,
    agentId,
    reason = null
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    validateManager(role);
    validateTicketId(ticketId);

    if (
        agentId !== null &&
        agentId !== undefined &&
        !UUID_REGEX.test(agentId)
    ) {
        throw createError(
            'Invalid support agent ID.',
            400
        );
    }

    const assignmentReason = validateReason(reason);

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Lock ticket and enforce tenant ownership.

        const ticketResult = await client.query(
            `
                SELECT
                    id,
                    organization_id,
                    assigned_agent_id,
                    conversation_id,
                    status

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

        if (ticketResult.rowCount !== 1) {
            throw createError(
                'Ticket not found in this organization.',
                404
            );
        }

        const ticket = ticketResult.rows[0];

        if (
            ['resolved', 'closed'].includes(ticket.status) &&
            agentId
        ) {
            throw createError(
                'Resolved or closed tickets cannot be assigned.',
                409
            );
        }

        // Validate target agent belongs to this organization
        // and has an active support_agent membership.

        if (agentId) {
            const agentResult = await client.query(
                `
                    SELECT
                        sa.id,
                        sa.organization_member_id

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
                    agentId,
                    organizationId
                ]
            );

            if (agentResult.rowCount !== 1) {
                throw createError(
                    'The selected agent is not an active member of this organization.',
                    400
                );
            }
        }

        const previousAgentId = ticket.assigned_agent_id;

        if (previousAgentId === (agentId || null)) {
            await client.query('COMMIT');

            return {
                changed: false,
                ticketId,
                assignedAgentId: previousAgentId
            };
        }

        // Close existing assignment history.

        await client.query(
            `
                UPDATE public.ticket_assignments

                SET unassigned_at = NOW()

                WHERE ticket_id = $1
                  AND unassigned_at IS NULL;
            `,
            [ticketId]
        );

        // Update ticket assignment.

        const updateResult = await client.query(
            `
                UPDATE public.tickets

                SET
                    assigned_agent_id = $1,
                    updated_at = NOW()

                WHERE id = $2
                  AND organization_id = $3

                RETURNING *;
            `,
            [
                agentId || null,
                ticketId,
                organizationId
            ]
        );

        // Insert a new assignment history record
        // only when an agent is assigned.

        let assignment = null;

        if (agentId) {
            const historyResult = await client.query(
                `
                    INSERT INTO public.ticket_assignments (
                        ticket_id,
                        support_agent_id,
                        assigned_by_member_id,
                        assignment_strategy,
                        assignment_reason
                    )

                    VALUES (
                        $1,
                        $2,
                        $3,
                        'manual',
                        $4
                    )

                    RETURNING *;
                `,
                [
                    ticketId,
                    agentId,
                    memberId,
                    assignmentReason
                ]
            );

            assignment = historyResult.rows[0];

            await client.query(
                `
                    UPDATE public.support_agents

                    SET last_assigned_at = NOW()

                    WHERE id = $1
                      AND organization_id = $2;
                `,
                [
                    agentId,
                    organizationId
                ]
            );
        }

        // Synchronize linked conversation assignment.

        if (ticket.conversation_id) {
            const conversationResult = await client.query(
                `
                    UPDATE public.conversations

                    SET assigned_agent_id = $1

                    WHERE id = $2
                      AND organization_id = $3;
                `,
                [
                    agentId || null,
                    ticket.conversation_id,
                    organizationId
                ]
            );

            if (conversationResult.rowCount !== 1) {
                throw createError(
                    'Conversation assignment synchronization failed.',
                    409
                );
            }
        }

        await client.query('COMMIT');

        return {
            changed: true,
            ticket: updateResult.rows[0],
            previousAgentId,
            assignedAgentId: agentId || null,
            assignment,
            action: !agentId
                ? 'unassigned'
                : previousAgentId
                    ? 'reassigned'
                    : 'assigned'
        };

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;

    } finally {
        client.release();
    }
};

// ============================================================
// UPDATE TICKET PRIORITY
// ============================================================

export const updateTicketPriority = async ({
    ticketId,
    organizationId,
    memberId,
    role,
    priority,
    reason = null
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    validateManager(role);
    validateTicketId(ticketId);

    if (!VALID_PRIORITIES.includes(priority)) {
        throw createError(
            'Invalid ticket priority.',
            400
        );
    }

    const priorityReason = validateReason(reason);

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const ticketResult = await client.query(
            `
                SELECT
                    id,
                    organization_id,
                    priority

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

        if (ticketResult.rowCount !== 1) {
            throw createError(
                'Ticket not found in this organization.',
                404
            );
        }

        const ticket = ticketResult.rows[0];

        if (ticket.priority === priority) {
            await client.query('COMMIT');

            return {
                changed: false,
                ticket
            };
        }

        const previousPriority = ticket.priority;

        const updated = await client.query(
            `
                UPDATE public.tickets

                SET
                    priority = $1,
                    updated_at = NOW()

                WHERE id = $2
                  AND organization_id = $3

                RETURNING *;
            `,
            [
                priority,
                ticketId,
                organizationId
            ]
        );

        const history = await client.query(
            `
                INSERT INTO public.ticket_priority_history (
                    organization_id,
                    ticket_id,
                    actor_member_id,
                    previous_priority,
                    new_priority,
                    reason
                )

                VALUES ($1, $2, $3, $4, $5, $6)

                RETURNING *;
            `,
            [
                organizationId,
                ticketId,
                memberId,
                previousPriority,
                priority,
                priorityReason
            ]
        );

        await client.query('COMMIT');

        return {
            changed: true,
            previousPriority,
            ticket: updated.rows[0],
            history: history.rows[0]
        };

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;

    } finally {
        client.release();
    }
};

// ============================================================
// GET ASSIGNMENT AND PRIORITY HISTORY
// ============================================================

export const getTicketManagementHistory = async ({
    ticketId,
    organizationId,
    memberId,
    role
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    validateTicketId(ticketId);

    const ticketResult = await pool.query(
        `
            SELECT id, assigned_agent_id
            FROM public.tickets
            WHERE id = $1
              AND organization_id = $2
              AND (
                    $3 IN ('owner', 'admin')
                    OR EXISTS (
                        SELECT 1
                        FROM public.support_agents sa
                        WHERE sa.id = tickets.assigned_agent_id
                          AND sa.organization_member_id = $4
                    )
              );
        `,
        [
            ticketId,
            organizationId,
            role,
            memberId
        ]
    );

    if (ticketResult.rowCount !== 1) {
        throw createError(
            'Ticket not found or access denied.',
            404
        );
    }

    const [assignments, priorities] = await Promise.all([
        pool.query(
            `
                SELECT
                    ta.*,
                    om.role AS assigned_by_role

                FROM public.ticket_assignments ta

                LEFT JOIN public.organization_members om
                    ON om.id = ta.assigned_by_member_id

                WHERE ta.ticket_id = $1

                ORDER BY ta.assigned_at DESC;
            `,
            [ticketId]
        ),

        pool.query(
            `
                SELECT *

                FROM public.ticket_priority_history

                WHERE ticket_id = $1
                  AND organization_id = $2

                ORDER BY created_at DESC;
            `,
            [
                ticketId,
                organizationId
            ]
        )
    ]);

    return {
        assignments: assignments.rows,
        priorityHistory: priorities.rows
    };
};