import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIVE_STATUSES = [
    'open',
    'in_progress',
    'pending'
];

const VALID_STATUSES = [
    ...ACTIVE_STATUSES,
    'resolved',
    'closed'
];

const VALID_PRIORITIES = [
    'urgent',
    'high',
    'medium',
    'low'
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
            'Unauthorized dashboard operation.',
            403
        );
    }
};

const resolveAgent = async ({
    organizationId,
    memberId
}) => {
    const result = await pool.query(
        `
            SELECT
                sa.id,
                sa.organization_member_id,
                sa.skills,
                sa.max_active_tickets,
                sa.availability_status

            FROM public.support_agents sa

            INNER JOIN public.organization_members om
                ON om.id = sa.organization_member_id

            WHERE om.organization_id = $1
              AND om.id = $2
              AND om.status = 'active'
              AND om.role = 'support_agent'

            LIMIT 1;
        `,
        [organizationId, memberId]
    );

    if (result.rowCount === 0) {
        throw createError(
            'Support agent profile not found.',
            404
        );
    }

    return result.rows[0];
};

// =====================================================
// 1. AGENT TICKET QUEUE WITH SERVER-SIDE SEARCH
// =====================================================

export const getAgentQueue = async ({
    organizationId,
    memberId,
    role,
    status,
    priority,
    search,
    page = 1,
    limit = 20
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    if (
        status &&
        !VALID_STATUSES.includes(status)
    ) {
        throw createError('Invalid ticket status.', 400);
    }

    if (
        priority &&
        !VALID_PRIORITIES.includes(priority)
    ) {
        throw createError('Invalid ticket priority.', 400);
    }

    const normalizedSearch = String(search ?? '').trim();

    if (normalizedSearch.length > 120) {
        throw createError(
            'Search query cannot exceed 120 characters.',
            400
        );
    }

    const safePage = Math.max(
        1,
        Number.parseInt(page, 10) || 1
    );

    const safeLimit = Math.min(
        100,
        Math.max(1, Number.parseInt(limit, 10) || 20)
    );

    const offset = (safePage - 1) * safeLimit;

    const values = [
        organizationId,
        memberId,
        role
    ];

    let filters = `
        WHERE t.organization_id = $1

          AND (
              $3 IN ('owner', 'admin')

              OR EXISTS (
                  SELECT 1

                  FROM public.support_agents sa

                  WHERE sa.id = t.assigned_agent_id
                    AND sa.organization_member_id = $2
              )
          )
    `;

    if (status) {
        values.push(status);

        filters += `
            AND t.status = $${values.length}
        `;
    }

    if (priority) {
        values.push(priority);

        filters += `
            AND t.priority = $${values.length}
        `;
    }

    // Search executes inside PostgreSQL.
    // POSITION avoids treating user-provided % and _
    // characters as SQL wildcard expressions.

    if (normalizedSearch) {
        values.push(normalizedSearch.toLowerCase());

        const searchParameter = `$${values.length}`;

        filters += `
            AND (
                POSITION(
                    ${searchParameter}
                    IN LOWER(COALESCE(t.title, ''))
                ) > 0

                OR POSITION(
                    ${searchParameter}
                    IN LOWER(COALESCE(t.description, ''))
                ) > 0

                OR POSITION(
                    ${searchParameter}
                    IN LOWER(COALESCE(c.customer_identifier, ''))
                ) > 0

                OR POSITION(
                    ${searchParameter}
                    IN LOWER(t.id::TEXT)
                ) > 0
            )
        `;
    }

    // COUNT and ticket retrieval use exactly the same filters.

    const countResult = await pool.query(
        `
            SELECT COUNT(*)::INTEGER AS total

            FROM public.tickets t

            LEFT JOIN public.conversations c
                ON c.id = t.conversation_id
               AND c.organization_id = t.organization_id

            ${filters};
        `,
        values
    );

    const result = await pool.query(
        `
            SELECT
                t.*,

                c.customer_identifier,

                c.status AS conversation_status,

                c.last_message_at

            FROM public.tickets t

            LEFT JOIN public.conversations c
                ON c.id = t.conversation_id
               AND c.organization_id = t.organization_id

            ${filters}

            ORDER BY

                CASE t.priority
                    WHEN 'urgent' THEN 1
                    WHEN 'high' THEN 2
                    WHEN 'medium' THEN 3
                    WHEN 'low' THEN 4
                    ELSE 5
                END,

                t.created_at DESC

            LIMIT $${values.length + 1}

            OFFSET $${values.length + 2};
        `,
        [
            ...values,
            safeLimit,
            offset
        ]
    );

    const total = Number(
        countResult.rows[0]?.total ?? 0
    );

    return {
        tickets: result.rows,

        pagination: {
            page: safePage,
            limit: safeLimit,
            total,
            totalPages: Math.ceil(total / safeLimit)
        },

        filters: {
            status: status || null,
            priority: priority || null,
            search: normalizedSearch || null
        }
    };
};

// =====================================================
// 2. AGENT WORKLOAD
// =====================================================

export const getAgentWorkload = async ({
    organizationId,
    memberId,
    role,
    targetMemberId
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    let agentMemberId = memberId;

    if (targetMemberId !== undefined) {
        if (!['owner', 'admin'].includes(role)) {
            throw createError(
                'Only owners and admins can inspect another agent.',
                403
            );
        }

        if (!UUID_REGEX.test(targetMemberId)) {
            throw createError(
                'Invalid target agent ID.',
                400
            );
        }

        agentMemberId = targetMemberId;
    }

    const agent = await resolveAgent({
        organizationId,
        memberId: agentMemberId
    });

    const result = await pool.query(
        `
            SELECT

                COUNT(*) FILTER (
                    WHERE t.status = 'open'
                )::INTEGER AS open_tickets,

                COUNT(*) FILTER (
                    WHERE t.status = 'in_progress'
                )::INTEGER AS in_progress_tickets,

                COUNT(*) FILTER (
                    WHERE t.status = 'pending'
                )::INTEGER AS pending_tickets,

                COUNT(*) FILTER (
                    WHERE t.status = 'resolved'
                )::INTEGER AS resolved_tickets,

                COUNT(*) FILTER (
                    WHERE t.status = 'closed'
                )::INTEGER AS closed_tickets,

                COUNT(*) FILTER (
                    WHERE t.priority = 'urgent'
                      AND t.status = ANY($3::TEXT[])
                )::INTEGER AS urgent_tickets,

                COUNT(*) FILTER (
                    WHERE t.priority = 'high'
                      AND t.status = ANY($3::TEXT[])
                )::INTEGER AS high_priority_tickets,

                COUNT(*) FILTER (
                    WHERE t.status = ANY($3::TEXT[])
                )::INTEGER AS active_tickets,

                COUNT(*)::INTEGER AS total_assigned_tickets

            FROM public.tickets t

            WHERE t.organization_id = $1
              AND t.assigned_agent_id = $2;
        `,
        [
            organizationId,
            agent.id,
            ACTIVE_STATUSES
        ]
    );

    const metrics = result.rows[0];

    const activeTickets = Number(metrics.active_tickets);
    const capacity = Number(agent.max_active_tickets);

    return {
        agent: {
            id: agent.id,
            organization_member_id:
                agent.organization_member_id,
            availability_status:
                agent.availability_status,
            max_active_tickets: capacity
        },

        metrics: {
            ...metrics,

            workload_percentage: capacity > 0
                ? Math.round(
                    (activeTickets / capacity) * 100
                )
                : 0,

            remaining_capacity: Math.max(
                capacity - activeTickets,
                0
            )
        }
    };
};

// =====================================================
// 3. ORGANIZATION DASHBOARD OVERVIEW
// =====================================================

export const getOrganizationDashboard = async ({
    organizationId,
    memberId,
    role
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    if (!['owner', 'admin'].includes(role)) {
        throw createError(
            'Only owners and admins can access the organization dashboard.',
            403
        );
    }

    const [ticketSummary, agentSummary] =
        await Promise.all([

            pool.query(
                `
                    SELECT

                        COUNT(*)::INTEGER AS total_tickets,

                        COUNT(*) FILTER (
                            WHERE status = 'open'
                        )::INTEGER AS open_tickets,

                        COUNT(*) FILTER (
                            WHERE status = 'in_progress'
                        )::INTEGER AS in_progress_tickets,

                        COUNT(*) FILTER (
                            WHERE status = 'pending'
                        )::INTEGER AS pending_tickets,

                        COUNT(*) FILTER (
                            WHERE status = 'resolved'
                        )::INTEGER AS resolved_tickets,

                        COUNT(*) FILTER (
                            WHERE status = 'closed'
                        )::INTEGER AS closed_tickets,

                        COUNT(*) FILTER (
                            WHERE priority = 'urgent'
                              AND status = ANY($2::TEXT[])
                        )::INTEGER AS active_urgent_tickets

                    FROM public.tickets

                    WHERE organization_id = $1;
                `,
                [organizationId, ACTIVE_STATUSES]
            ),

            pool.query(
                `
                    SELECT

                        sa.id AS agent_id,

                        om.id AS member_id,

                        sa.skills,

                        sa.availability_status,

                        sa.max_active_tickets,

                        COUNT(t.id) FILTER (
                            WHERE t.status = ANY($2::TEXT[])
                        )::INTEGER AS active_tickets,

                        COUNT(t.id) FILTER (
                            WHERE t.status = 'resolved'
                        )::INTEGER AS resolved_tickets,

                        COUNT(t.id) FILTER (
                            WHERE t.status = 'closed'
                        )::INTEGER AS closed_tickets

                    FROM public.support_agents sa

                    INNER JOIN public.organization_members om
                        ON om.id = sa.organization_member_id

                    LEFT JOIN public.tickets t
                        ON t.assigned_agent_id = sa.id
                       AND t.organization_id = om.organization_id

                    WHERE om.organization_id = $1
                      AND om.status = 'active'
                      AND om.role = 'support_agent'

                    GROUP BY
                        sa.id,
                        om.id

                    ORDER BY
                        active_tickets DESC,
                        sa.id ASC;
                `,
                [organizationId, ACTIVE_STATUSES]
            )
        ]);

    return {
        tickets: ticketSummary.rows[0],
        agents: agentSummary.rows,
        agentCount: agentSummary.rowCount,
        generatedAt: new Date().toISOString()
    };
};