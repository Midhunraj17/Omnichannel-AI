import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_FEEDBACK_TYPES = [
    'resolution_quality',
    'suggestion_helpfulness',
    'suggestion_outcome',
    'general'
];

const VALID_ROLES = [
    'owner',
    'admin',
    'support_agent'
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
            'Unauthorized feedback operation.',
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

const validateFeedback = ({
    feedbackType,
    rating,
    suggestionAccepted,
    resolutionSuccessful,
    comments,
    metadata
}) => {

    if (
        !VALID_FEEDBACK_TYPES.includes(feedbackType)
    ) {
        throw createError(
            'Invalid feedback type.',
            400
        );
    }

    if (
        rating !== undefined &&
        rating !== null &&
        (
            !Number.isInteger(rating) ||
            rating < 1 ||
            rating > 5
        )
    ) {
        throw createError(
            'Rating must be an integer between 1 and 5.',
            400
        );
    }

    if (
        suggestionAccepted !== undefined &&
        suggestionAccepted !== null &&
        typeof suggestionAccepted !== 'boolean'
    ) {
        throw createError(
            'Suggestion acceptance must be a boolean.',
            400
        );
    }

    if (
        resolutionSuccessful !== undefined &&
        resolutionSuccessful !== null &&
        typeof resolutionSuccessful !== 'boolean'
    ) {
        throw createError(
            'Resolution outcome must be a boolean.',
            400
        );
    }

    if (
        comments !== undefined &&
        comments !== null &&
        (
            typeof comments !== 'string' ||
            comments.length > 4000
        )
    ) {
        throw createError(
            'Feedback comments cannot exceed 4000 characters.',
            400
        );
    }

    if (
        metadata !== undefined &&
        (
            metadata === null ||
            typeof metadata !== 'object' ||
            Array.isArray(metadata)
        )
    ) {
        throw createError(
            'Feedback metadata must be a JSON object.',
            400
        );
    }

    const normalizedComments =
        comments?.trim() || null;

    if (
        rating == null &&
        suggestionAccepted == null &&
        resolutionSuccessful == null &&
        !normalizedComments
    ) {
        throw createError(
            'At least one feedback field is required.',
            400
        );
    }

    return {
        feedbackType,
        rating: rating ?? null,
        suggestionAccepted: suggestionAccepted ?? null,
        resolutionSuccessful: resolutionSuccessful ?? null,
        comments: normalizedComments,
        metadata: metadata ?? {}
    };
};


// ============================================================
// AUTHORIZED TICKET VALIDATION
// ============================================================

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
            SELECT
                t.id,
                t.organization_id,
                t.status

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

    if (result.rowCount !== 1) {

        throw createError(
            'Ticket not found or access denied.',
            404
        );

    }

    return result.rows[0];

};


// ============================================================
// 1. SUBMIT TICKET FEEDBACK
// ============================================================

export const createTicketFeedbackService = ({
    db = pool
} = {}) => {

    const submitFeedback = async ({
        ticketId,
        organizationId,
        memberId,
        role,
        feedbackType,
        rating,
        suggestionAccepted,
        resolutionSuccessful,
        comments,
        metadata
    }) => {

        validateContext({
            organizationId,
            memberId,
            role
        });

        validateTicketId(ticketId);

        const feedback = validateFeedback({
            feedbackType,
            rating,
            suggestionAccepted,
            resolutionSuccessful,
            comments,
            metadata
        });

        const client = await db.connect();

        try {

            await client.query('BEGIN');

            await loadAuthorizedTicket(
                client,
                {
                    ticketId,
                    organizationId,
                    memberId,
                    role,
                    lock: true
                }
            );

            const result = await client.query(

                `
                    INSERT INTO public.ticket_feedback (

                        organization_id,

                        ticket_id,

                        submitted_by_member_id,

                        feedback_type,

                        rating,

                        suggestion_accepted,

                        resolution_successful,

                        comments,

                        source,

                        metadata

                    )

                    VALUES (

                        $1, $2, $3, $4, $5,
                        $6, $7, $8, 'agent', $9

                    )

                    RETURNING *;
                `,

                [
                    organizationId,
                    ticketId,
                    memberId,
                    feedback.feedbackType,
                    feedback.rating,
                    feedback.suggestionAccepted,
                    feedback.resolutionSuccessful,
                    feedback.comments,
                    JSON.stringify(feedback.metadata)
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


    // ========================================================
    // 2. GET TICKET FEEDBACK
    // ========================================================

    const getTicketFeedback = async ({
        ticketId,
        organizationId,
        memberId,
        role,
        page = 1,
        limit = 20
    }) => {

        validateContext({
            organizationId,
            memberId,
            role
        });

        validateTicketId(ticketId);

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

        const offset =
            (safePage - 1) * safeLimit;

        await loadAuthorizedTicket(
            db,
            {
                ticketId,
                organizationId,
                memberId,
                role
            }
        );

        const [feedbackResult, countResult] =
            await Promise.all([

                db.query(

                    `
                        SELECT

                            tf.id,

                            tf.organization_id,

                            tf.ticket_id,

                            tf.submitted_by_member_id,

                            tf.feedback_type,

                            tf.rating,

                            tf.suggestion_accepted,

                            tf.resolution_successful,

                            tf.comments,

                            tf.source,

                            tf.metadata,

                            tf.created_at

                        FROM public.ticket_feedback tf

                        WHERE tf.ticket_id = $1

                          AND tf.organization_id = $2

                        ORDER BY tf.created_at DESC

                        LIMIT $3

                        OFFSET $4;
                    `,

                    [
                        ticketId,
                        organizationId,
                        safeLimit,
                        offset
                    ]

                ),

                db.query(

                    `
                        SELECT COUNT(*)::INTEGER AS total

                        FROM public.ticket_feedback

                        WHERE ticket_id = $1

                          AND organization_id = $2;
                    `,

                    [
                        ticketId,
                        organizationId
                    ]

                )

            ]);

        const total =
            countResult.rows[0].total;

        return {

            feedback: feedbackResult.rows,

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
        submitFeedback,
        getTicketFeedback
    };

};


const defaultService =
    createTicketFeedbackService();

export const submitTicketFeedback =
    defaultService.submitFeedback;

export const getTicketFeedback =
    defaultService.getTicketFeedback;