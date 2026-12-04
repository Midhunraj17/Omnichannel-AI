import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

const TRANSITIONS = {
    open: [
        'in_progress',
        'pending',
        'resolved',
        'closed'
    ],

    in_progress: [
        'pending',
        'resolved',
        'closed'
    ],

    pending: [
        'in_progress',
        'resolved',
        'closed'
    ],

    resolved: [
        'open',
        'closed'
    ],

    closed: [
        'open'
    ]
};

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
        throw createError(
            'Invalid ticket ID.',
            400
        );
    }
};

// =====================================================
// AUTHORIZED TICKET ACCESS
// =====================================================

const loadAuthorizedTicket = async (
    client,
    {
        ticketId,
        organizationId,
        memberId,
        role,
        lock = false
    }
) => {
    const result = await client.query(
        `
            SELECT t.*

            FROM public.tickets t

            WHERE t.id = $1

              AND t.organization_id = $2

              AND (
                    $3 IN ('owner', 'admin')

                    OR EXISTS (
                        SELECT 1

                        FROM public.support_agents sa

                        WHERE sa.id = t.assigned_agent_id

                          AND sa.organization_member_id = $4
                    )
              )

            LIMIT 1

            ${lock ? 'FOR UPDATE OF t' : ''};
        `,
        [
            ticketId,
            organizationId,
            role,
            memberId
        ]
    );

    if (result.rowCount === 0) {
        throw createError(
            'Ticket not found or access denied.',
            404
        );
    }

    return result.rows[0];
};

// =====================================================
// 1. LIST TICKETS
// =====================================================

export const listTickets = async ({
    organizationId,
    memberId,
    role,
    status,
    priority,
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
        throw createError(
            'Invalid ticket status.',
            400
        );
    }

    if (
        priority &&
        !VALID_PRIORITIES.includes(priority)
    ) {
        throw createError(
            'Invalid ticket priority.',
            400
        );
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

    const countResult = await pool.query(
        `
            SELECT COUNT(*)::INTEGER AS total

            FROM public.tickets t

            ${filters};
        `,
        values
    );

    const result = await pool.query(
        `
            SELECT t.*

            FROM public.tickets t

            ${filters}

            ORDER BY

                CASE t.priority
                    WHEN 'urgent' THEN 1
                    WHEN 'high' THEN 2
                    WHEN 'medium' THEN 3
                    WHEN 'low' THEN 4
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

    const total = countResult.rows[0].total;

    return {
        tickets: result.rows,

        pagination: {
            page: safePage,
            limit: safeLimit,
            total,
            totalPages: Math.ceil(total / safeLimit)
        }
    };
};

// =====================================================
// 2. GET TICKET DETAILS
// =====================================================

export const getTicketDetails = async ({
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

    const ticket = await loadAuthorizedTicket(
        pool,
        {
            ticketId,
            organizationId,
            memberId,
            role
        }
    );

    const [comments, history] = await Promise.all([
        pool.query(
            `
                SELECT *

                FROM public.ticket_comments

                WHERE ticket_id = $1

                ORDER BY created_at ASC;
            `,
            [ticketId]
        ),

        pool.query(
            `
                SELECT *

                FROM public.ticket_status_history

                WHERE ticket_id = $1

                ORDER BY created_at ASC;
            `,
            [ticketId]
        )
    ]);

    return {
        ticket,
        comments: comments.rows,
        statusHistory: history.rows
    };
};

// =====================================================
// 3. UPDATE TICKET STATUS
// =====================================================

export const updateTicketStatus = async ({
    ticketId,
    organizationId,
    memberId,
    role,
    newStatus,
    note = null
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    validateTicketId(ticketId);

    if (!VALID_STATUSES.includes(newStatus)) {
        throw createError(
            'Invalid ticket status.',
            400
        );
    }

    if (
        note !== null &&
        (
            typeof note !== 'string' ||
            note.length > 2000
        )
    ) {
        throw createError(
            'Status note cannot exceed 2000 characters.',
            400
        );
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const ticket = await loadAuthorizedTicket(
            client,
            {
                ticketId,
                organizationId,
                memberId,
                role,
                lock: true
            }
        );

        const previousStatus = ticket.status;

        if (previousStatus === newStatus) {
            await client.query('COMMIT');

            return {
                changed: false,
                ticket
            };
        }

        if (
            !TRANSITIONS[previousStatus]?.includes(newStatus)
        ) {
            throw createError(
                `Transition from ${previousStatus} to ${newStatus} is not permitted.`,
                409
            );
        }

        if (
            newStatus === 'open' &&
            ['resolved', 'closed'].includes(previousStatus) &&
            !['owner', 'admin'].includes(role)
        ) {
            throw createError(
                'Only owners and admins can reopen tickets.',
                403
            );
        }

        const updated = await client.query(
            `
                UPDATE public.tickets

                SET

                    status = $1,

                    updated_at = NOW(),

                    resolved_at = CASE
                        WHEN $1 = 'resolved' THEN NOW()
                        WHEN $1 = 'open' THEN NULL
                        ELSE resolved_at
                    END,

                    closed_at = CASE
                        WHEN $1 = 'closed' THEN NOW()
                        WHEN $1 = 'open' THEN NULL
                        ELSE closed_at
                    END

                WHERE id = $2

                  AND organization_id = $3

                RETURNING *;
            `,
            [
                newStatus,
                ticketId,
                organizationId
            ]
        );

        await client.query(
            `
                INSERT INTO public.ticket_status_history (

                    organization_id,

                    ticket_id,

                    actor_member_id,

                    previous_status,

                    new_status,

                    note

                )

                VALUES ($1, $2, $3, $4, $5, $6);
            `,
            [
                organizationId,
                ticketId,
                memberId,
                previousStatus,
                newStatus,
                note?.trim() || null
            ]
        );

        await client.query('COMMIT');

        return {
            changed: true,
            previousStatus,
            ticket: updated.rows[0]
        };

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;

    } finally {
        client.release();
    }
};

// =====================================================
// 4. ADD TICKET COMMENT
// =====================================================

export const addTicketComment = async ({
    ticketId,
    organizationId,
    memberId,
    role,
    body
}) => {
    validateContext({
        organizationId,
        memberId,
        role
    });

    validateTicketId(ticketId);

    if (
        typeof body !== 'string' ||
        !body.trim() ||
        body.trim().length > 10000
    ) {
        throw createError(
            'Comment must contain 1–10000 characters.',
            400
        );
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const ticket = await loadAuthorizedTicket(
            client,
            {
                ticketId,
                organizationId,
                memberId,
                role,
                lock: true
            }
        );

        if (ticket.status === 'closed') {
            throw createError(
                'Cannot comment on a closed ticket.',
                409
            );
        }

        const result = await client.query(
            `
                INSERT INTO public.ticket_comments (

                    ticket_id,

                    author_member_id,

                    author_type,

                    body

                )

                VALUES ($1, $2, 'agent', $3)

                RETURNING *;
            `,
            [
                ticketId,
                memberId,
                body.trim()
            ]
        );

        await client.query(
            `
                UPDATE public.tickets

                SET updated_at = NOW()

                WHERE id = $1

                  AND organization_id = $2;
            `,
            [
                ticketId,
                organizationId
            ]
        );

        await client.query('COMMIT');

        return result.rows[0];

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;

    } finally {
        client.release();
    }
};

// =====================================================
// 5. GET TICKET COMMENTS
// =====================================================

export const getTicketComments = async ({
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

    await loadAuthorizedTicket(
        pool,
        {
            ticketId,
            organizationId,
            memberId,
            role
        }
    );

    const result = await pool.query(
        `
            SELECT *

            FROM public.ticket_comments

            WHERE ticket_id = $1

            ORDER BY created_at ASC;
        `,
        [ticketId]
    );

    return result.rows;
};