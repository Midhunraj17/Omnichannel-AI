import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = [
    'owner',
    'admin',
    'support_agent'
];

const VALID_DECISIONS = [
    'accepted',
    'rejected'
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
            'Unauthorized resolution suggestion operation.',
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


const validateSuggestionId = suggestionId => {

    if (!UUID_REGEX.test(suggestionId ?? '')) {

        throw createError(
            'Invalid suggestion ID.',
            400
        );

    }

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

                t.title,

                t.description,

                t.category,

                t.subcategory,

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
// RESOLUTION SUGGESTION SERVICE
// ============================================================

export const createTicketResolutionSuggestionService = ({

    db = pool

} = {}) => {


    // ========================================================
    // 1. GENERATE RESOLUTION SUGGESTIONS
    // ========================================================

    const generateSuggestions = async ({

        ticketId,

        organizationId,

        memberId,

        role,

        limit = 5

    }) => {

        validateContext({

            organizationId,

            memberId,

            role

        });

        validateTicketId(ticketId);


        const safeLimit = Math.min(

            10,

            Math.max(

                1,

                Number.parseInt(limit, 10) || 5

            )

        );


        const client = await db.connect();


        try {

            await client.query('BEGIN');


            // ------------------------------------------------
            // STEP 1: AUTHORIZE TARGET TICKET
            // ------------------------------------------------

            const targetTicket = await loadAuthorizedTicket(

                client,

                {

                    ticketId,

                    organizationId,

                    memberId,

                    role,

                    lock: true

                }

            );


            if (

                ['resolved', 'closed'].includes(

                    targetTicket.status

                )

            ) {

                throw createError(

                    'Resolution suggestions cannot be generated for a closed ticket.',

                    409

                );

            }


            // ------------------------------------------------
            // STEP 2: FIND HISTORICAL RESOLUTIONS
            // ------------------------------------------------

            const historicalResult = await client.query(

                `

                    SELECT DISTINCT ON (source.id)

                        source.id AS source_ticket_id,

                        source.title AS source_ticket_title,

                        source.category,

                        source.subcategory,

                        source.status AS source_status,

                        source_comment.id AS source_comment_id,

                        source_comment.body AS resolution_text,

                        source_comment.created_at AS resolution_created_at,

                        source_member.similarity_score,

                        source.resolved_at

                    FROM public.ticket_cluster_members target_member

                    INNER JOIN public.ticket_cluster_members source_member

                        ON source_member.organization_id =
                            target_member.organization_id

                       AND source_member.cluster_id =
                            target_member.cluster_id

                    INNER JOIN public.tickets source

                        ON source.id = source_member.ticket_id

                       AND source.organization_id =
                            source_member.organization_id

                    INNER JOIN public.ticket_comments source_comment

                        ON source_comment.ticket_id = source.id

                       AND source_comment.author_type = 'agent'

                    WHERE target_member.organization_id = $1

                      AND target_member.ticket_id = $2

                      AND source.id <> $2

                      AND source.status IN ('resolved', 'closed')

                      AND LENGTH(TRIM(source_comment.body)) >= 20

                    ORDER BY

                        source.id,

                        source_comment.created_at DESC

                    LIMIT $3;

                `,

                [

                    organizationId,

                    ticketId,

                    safeLimit

                ]

            );


            // ------------------------------------------------
            // STEP 3: PERSIST SUGGESTIONS
            // ------------------------------------------------

            const suggestions = [];


            for (const historical of historicalResult.rows) {

                const confidence = Math.min(

                    0.95,

                    Math.max(

                        0.10,

                        Number(

                            historical.similarity_score

                        ) || 0

                    )

                );


                const rationale =

                    `Based on a previously ${historical.source_status} ` +

                    `ticket with a similar issue: ` +

                    `${historical.source_ticket_title}`;


                const inserted = await client.query(

                    `

                        INSERT INTO public.ticket_resolution_suggestions (

                            organization_id,

                            ticket_id,

                            source_ticket_id,

                            source_comment_id,

                            suggestion_text,

                            rationale,

                            confidence_score,

                            metadata

                        )

                        VALUES (

                            $1,

                            $2,

                            $3,

                            $4,

                            $5,

                            $6,

                            $7,

                            $8::JSONB

                        )

                        ON CONFLICT (

                            ticket_id,

                            source_comment_id

                        )

                        DO UPDATE SET

                            suggestion_text = EXCLUDED.suggestion_text,

                            rationale = EXCLUDED.rationale,

                            confidence_score = EXCLUDED.confidence_score,

                            metadata = EXCLUDED.metadata

                        RETURNING *;

                    `,

                    [

                        organizationId,

                        ticketId,

                        historical.source_ticket_id,

                        historical.source_comment_id,

                        historical.resolution_text,

                        rationale,

                        confidence,

                        JSON.stringify({

                            sourceTicketTitle:
                                historical.source_ticket_title,

                            sourceCategory:
                                historical.category,

                            sourceSubcategory:
                                historical.subcategory,

                            sourceResolvedAt:
                                historical.resolved_at,

                            retrievalMethod:
                                'ticket_cluster_history'

                        })

                    ]

                );


                suggestions.push(inserted.rows[0]);

            }


            await client.query('COMMIT');


            suggestions.sort(

                (a, b) =>

                    Number(b.confidence_score) -

                    Number(a.confidence_score)

            );


            return {

                success: true,

                ticketId,

                suggestions,

                total: suggestions.length,

                generatedAt: new Date().toISOString()

            };


        } catch (error) {

            await client.query('ROLLBACK');

            throw error;

        } finally {

            client.release();

        }

    };


    // ========================================================
    // 2. GET EXISTING SUGGESTIONS
    // ========================================================

    const getSuggestions = async ({

        ticketId,

        organizationId,

        memberId,

        role,

        page = 1,

        limit = 10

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

            50,

            Math.max(

                1,

                Number.parseInt(limit, 10) || 10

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


        const [suggestionResult, countResult] =

            await Promise.all([

                db.query(

                    `

                        SELECT

                            trs.id,

                            trs.ticket_id,

                            trs.source_ticket_id,

                            trs.source_comment_id,

                            trs.suggestion_text,

                            trs.rationale,

                            trs.confidence_score,

                            trs.status,

                            trs.generated_at,

                            trs.reviewed_at,

                            trs.metadata

                        FROM public.ticket_resolution_suggestions trs

                        WHERE trs.organization_id = $1

                          AND trs.ticket_id = $2

                        ORDER BY

                            trs.confidence_score DESC,

                            trs.generated_at DESC

                        LIMIT $3

                        OFFSET $4;

                    `,

                    [

                        organizationId,

                        ticketId,

                        safeLimit,

                        offset

                    ]

                ),


                db.query(

                    `

                        SELECT COUNT(*)::INTEGER AS total

                        FROM public.ticket_resolution_suggestions

                        WHERE organization_id = $1

                          AND ticket_id = $2;

                    `,

                    [

                        organizationId,

                        ticketId

                    ]

                )

            ]);


        const total = countResult.rows[0].total;


        return {

            suggestions: suggestionResult.rows,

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
    // 3. ACCEPT OR REJECT A SUGGESTION
    // ========================================================

    const reviewSuggestion = async ({

        ticketId,

        suggestionId,

        organizationId,

        memberId,

        role,

        decision

    }) => {

        validateContext({

            organizationId,

            memberId,

            role

        });

        validateTicketId(ticketId);

        validateSuggestionId(suggestionId);


        if (!VALID_DECISIONS.includes(decision)) {

            throw createError(

                'Decision must be accepted or rejected.',

                400

            );

        }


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

                    UPDATE public.ticket_resolution_suggestions

                    SET

                        status = $1,

                        reviewed_by_member_id = $2,

                        reviewed_at = NOW()

                    WHERE id = $3

                      AND ticket_id = $4

                      AND organization_id = $5

                      AND status = 'pending'

                    RETURNING *;

                `,

                [

                    decision,

                    memberId,

                    suggestionId,

                    ticketId,

                    organizationId

                ]

            );


            if (result.rowCount !== 1) {

                throw createError(

                    'Suggestion not found or already reviewed.',

                    404

                );

            }


            await client.query('COMMIT');


            return result.rows[0];


        } catch (error) {

            await client.query('ROLLBACK');

            throw error;

        } finally {

            client.release();

        }

    };


    return {

        generateSuggestions,

        getSuggestions,

        reviewSuggestion

    };

};


// ============================================================
// PRODUCTION SERVICE
// ============================================================

const defaultService =

    createTicketResolutionSuggestionService();


export const generateTicketResolutionSuggestions =

    defaultService.generateSuggestions;


export const getTicketResolutionSuggestions =

    defaultService.getSuggestions;


export const reviewTicketResolutionSuggestion =

    defaultService.reviewSuggestion;