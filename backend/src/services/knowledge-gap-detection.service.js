import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = [
    'owner',
    'admin'
];

const VALID_GAP_STATUSES = [
    'open',
    'acknowledged',
    'resolved',
    'ignored'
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
            'Only organization owners and administrators can access knowledge gap detection.',
            403
        );

    }

};


// ============================================================
// SERVICE
// ============================================================

export const createKnowledgeGapDetectionService = ({

    db = pool

} = {}) => {


    // ========================================================
    // 1. DETECT KNOWLEDGE GAPS
    // ========================================================

    const detectKnowledgeGaps = async ({

        organizationId,

        role

    }) => {

        validateContext({
            organizationId,
            role
        });

        const client = await db.connect();

        try {

            await client.query('BEGIN');


            // ------------------------------------------------
            // ANALYZE TICKET CLUSTERS AND KNOWLEDGE COVERAGE
            // ------------------------------------------------

            const analysis = await client.query(

                `

                    WITH cluster_signals AS (

                        SELECT

                            tc.id AS cluster_id,

                            tc.organization_id,

                            tc.cluster_label,

                            tc.category,

                            tc.subcategory,

                            tc.ticket_count,

                            COUNT(DISTINCT t.id)::INTEGER
                                AS analyzed_ticket_count,

                            AVG(tf.rating) FILTER (

                                WHERE tf.rating IS NOT NULL

                            ) AS average_feedback_rating,

                            COUNT(tf.resolution_successful) FILTER (

                                WHERE tf.resolution_successful IS NOT NULL

                            )::INTEGER AS feedback_sample_count,

                            CASE

                                WHEN COUNT(tf.resolution_successful) FILTER (

                                    WHERE tf.resolution_successful IS NOT NULL

                                ) = 0

                                THEN NULL

                                ELSE

                                    COUNT(*) FILTER (

                                        WHERE tf.resolution_successful = TRUE

                                    )::DOUBLE PRECISION /

                                    COUNT(tf.resolution_successful) FILTER (

                                        WHERE tf.resolution_successful IS NOT NULL

                                    )

                            END AS resolution_success_rate

                        FROM public.ticket_clusters tc

                        INNER JOIN public.ticket_cluster_members tcm

                            ON tcm.cluster_id = tc.id

                           AND tcm.organization_id = tc.organization_id

                        INNER JOIN public.tickets t

                            ON t.id = tcm.ticket_id

                           AND t.organization_id = tc.organization_id

                        LEFT JOIN public.ticket_feedback tf

                            ON tf.ticket_id = t.id

                           AND tf.organization_id = t.organization_id

                           AND tf.feedback_type IN (

                                'resolution_quality',

                                'suggestion_outcome'

                           )

                        WHERE tc.organization_id = $1

                        GROUP BY

                            tc.id,

                            tc.organization_id,

                            tc.cluster_label,

                            tc.category,

                            tc.subcategory,

                            tc.ticket_count

                        HAVING COUNT(DISTINCT t.id) >= 2

                    ),

                    cluster_queries AS (

                        SELECT

                            cs.*,

                            (

                                SELECT

                                    string_agg(

                                        token || ':*',

                                        ' | '

                                    )

                                FROM (

                                    SELECT DISTINCT token

                                    FROM regexp_split_to_table(

                                        LOWER(

                                            CONCAT_WS(

                                                ' ',

                                                cs.cluster_label,

                                                cs.category,

                                                cs.subcategory

                                            )

                                        ),

                                        '[^a-z0-9]+'

                                    ) AS token

                                    WHERE LENGTH(token) >= 3

                                    AND token NOT IN (

                                        'the',

                                        'and',

                                        'for',

                                        'with',

                                        'from',

                                        'this',

                                        'that',

                                        'have',

                                        'has',

                                        'was',

                                        'are',

                                        'not',

                                        'issue',

                                        'problem',

                                        'customer'

                                    )

                                ) tokens

                            ) AS search_query

                        FROM cluster_signals cs

                    ),

                    knowledge_coverage AS (

                        SELECT

                            cq.cluster_id,

                            cq.organization_id,

                            cq.cluster_label,

                            cq.category,

                            cq.subcategory,

                            cq.ticket_count,

                            cq.analyzed_ticket_count,

                            cq.average_feedback_rating,

                            cq.feedback_sample_count,

                            cq.resolution_success_rate,

                            COUNT(DISTINCT kc.id)::INTEGER
                                AS matching_chunk_count,

                            COUNT(DISTINCT kd.id)::INTEGER
                                AS matching_document_count,

                            (

                                SELECT COUNT(*)::INTEGER

                                FROM public.knowledge_documents docs

                                INNER JOIN public.knowledge_bases bases

                                    ON bases.id = docs.knowledge_base_id

                                WHERE bases.organization_id =
                                    cq.organization_id

                                  AND bases.status = 'active'

                                  AND docs.status = 'completed'

                            ) AS available_document_count

                        FROM cluster_queries cq

                        LEFT JOIN public.knowledge_bases kb

                            ON kb.organization_id = cq.organization_id

                           AND kb.status = 'active'

                        LEFT JOIN public.knowledge_documents kd

                            ON kd.knowledge_base_id = kb.id

                           AND kd.status = 'completed'

                        LEFT JOIN public.knowledge_chunks kc

                            ON kc.document_id = kd.id

                           AND cq.search_query IS NOT NULL

                           AND to_tsvector(

                                'pg_catalog.simple',

                                kc.content

                           ) @@ to_tsquery(

                                'pg_catalog.simple',

                                cq.search_query

                           )

                        GROUP BY

                            cq.cluster_id,

                            cq.organization_id,

                            cq.cluster_label,

                            cq.category,

                            cq.subcategory,

                            cq.ticket_count,

                            cq.analyzed_ticket_count,

                            cq.average_feedback_rating,

                            cq.feedback_sample_count,

                            cq.resolution_success_rate

                    )

                    SELECT *

                    FROM knowledge_coverage

                    ORDER BY

                        matching_chunk_count ASC,

                        feedback_sample_count DESC,

                        ticket_count DESC;

                `,

                [
                    organizationId
                ]

            );


            // ------------------------------------------------
            // CLASSIFY AND PERSIST DETECTED GAPS
            // ------------------------------------------------

            const detectedGaps = [];

            let gapsCreated = 0;

            let gapsUpdated = 0;


            for (const cluster of analysis.rows) {

                const averageRating =

                    cluster.average_feedback_rating === null

                        ? null

                        : Number(
                            cluster.average_feedback_rating
                        );


                const successRate =

                    cluster.resolution_success_rate === null

                        ? null

                        : Number(
                            cluster.resolution_success_rate
                        );


                const matchingChunks = Number(
                    cluster.matching_chunk_count
                );


                const availableDocuments = Number(
                    cluster.available_document_count
                );


                let gapType = null;

                let severity = 'medium';


                // --------------------------------------------
                // GAP 1: NO KNOWLEDGE MATCH
                // --------------------------------------------

                if (

                    matchingChunks === 0

                ) {

                    gapType = 'no_knowledge_match';

                    severity = availableDocuments === 0
                        ? 'critical'
                        : 'high';

                }


                // --------------------------------------------
                // GAP 2: LOW FEEDBACK
                // --------------------------------------------

                else if (

                    averageRating !== null &&

                    averageRating < 3

                ) {

                    gapType = 'low_feedback';

                    severity = averageRating < 2
                        ? 'critical'
                        : 'high';

                }


                // --------------------------------------------
                // GAP 3: LOW RESOLUTION SUCCESS
                // --------------------------------------------

                else if (

                    successRate !== null &&

                    Number(cluster.feedback_sample_count) >= 3 &&

                    successRate < 0.60

                ) {

                    gapType = 'low_resolution_success';

                    severity = successRate < 0.30
                        ? 'critical'
                        : 'high';

                }


                // No detected gap for this cluster.
                if (!gapType) {

                    continue;

                }


                const title =

                    `Knowledge gap: ${cluster.cluster_label}`;


                const description =

                    gapType === 'no_knowledge_match'

                        ? 'Recurring ticket cluster has no matching content in the active organizational knowledge bases.'

                        : gapType === 'low_feedback'

                            ? 'Historical ticket feedback indicates poor resolution quality for this recurring issue.'

                            : 'Historical feedback indicates a low successful-resolution rate for this recurring issue.';


                const metadata = {

                    category: cluster.category,

                    subcategory: cluster.subcategory,

                    analyzedTicketCount:
                        Number(cluster.analyzed_ticket_count),

                    feedbackSampleCount:
                        Number(cluster.feedback_sample_count),

                    availableDocumentCount:
                        availableDocuments,

                    detectionMethod:
                        'cluster_knowledge_coverage_analysis',

                    detectedAt:
                        new Date().toISOString()

                };


                const result = await client.query(

                    `

                        INSERT INTO public.ticket_knowledge_gaps (

                            organization_id,

                            cluster_id,

                            gap_type,

                            gap_title,

                            gap_description,

                            ticket_count,

                            matching_chunk_count,

                            matching_document_count,

                            average_feedback_rating,

                            resolution_success_rate,

                            severity,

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

                            $8,

                            $9,

                            $10,

                            $11,

                            $12::JSONB

                        )

                        ON CONFLICT (

                            organization_id,

                            cluster_id

                        )

                        DO UPDATE SET

                            gap_type = EXCLUDED.gap_type,

                            gap_title = EXCLUDED.gap_title,

                            gap_description = EXCLUDED.gap_description,

                            ticket_count = EXCLUDED.ticket_count,

                            matching_chunk_count =
                                EXCLUDED.matching_chunk_count,

                            matching_document_count =
                                EXCLUDED.matching_document_count,

                            average_feedback_rating =
                                EXCLUDED.average_feedback_rating,

                            resolution_success_rate =
                                EXCLUDED.resolution_success_rate,

                            severity = EXCLUDED.severity,

                            last_detected_at = NOW(),

                            metadata = EXCLUDED.metadata

                        RETURNING *;

                    `,

                    [

                        organizationId,

                        cluster.cluster_id,

                        gapType,

                        title,

                        description,

                        Number(cluster.analyzed_ticket_count),

                        matchingChunks,

                        Number(cluster.matching_document_count),

                        averageRating,

                        successRate,

                        severity,

                        JSON.stringify(metadata)

                    ]

                );


                const gap = result.rows[0];

                detectedGaps.push(gap);


                if (result.rowCount > 0) {

                    gapsCreated++;

                }

            }


            await client.query('COMMIT');


            return {

                success: true,

                organizationId,

                clustersAnalyzed: analysis.rowCount,

                gapsDetected: detectedGaps.length,

                gaps: detectedGaps,

                completedAt: new Date().toISOString()

            };


        } catch (error) {

            await client.query('ROLLBACK');

            throw error;

        } finally {

            client.release();

        }

    };


    // ========================================================
    // 2. GET KNOWLEDGE GAPS
    // ========================================================

    const getKnowledgeGaps = async ({

        organizationId,

        role,

        page = 1,

        limit = 20,

        status,

        severity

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


        if (

            status &&

            !VALID_GAP_STATUSES.includes(status)

        ) {

            throw createError(
                'Invalid knowledge gap status.',
                400
            );

        }


        const validSeverities = [
            'low',
            'medium',
            'high',
            'critical'
        ];


        if (

            severity &&

            !validSeverities.includes(severity)

        ) {

            throw createError(
                'Invalid knowledge gap severity.',
                400
            );

        }


        const offset =
            (safePage - 1) * safeLimit;


        const result = await db.query(

            `

                SELECT

                    kg.id,

                    kg.organization_id,

                    kg.cluster_id,

                    kg.gap_type,

                    kg.gap_title,

                    kg.gap_description,

                    kg.ticket_count,

                    kg.matching_chunk_count,

                    kg.matching_document_count,

                    kg.average_feedback_rating,

                    kg.resolution_success_rate,

                    kg.severity,

                    kg.status,

                    kg.detected_at,

                    kg.last_detected_at,

                    kg.metadata,

                    tc.cluster_label,

                    tc.category,

                    tc.subcategory

                FROM public.ticket_knowledge_gaps kg

                INNER JOIN public.ticket_clusters tc

                    ON tc.id = kg.cluster_id

                   AND tc.organization_id = kg.organization_id

                WHERE kg.organization_id = $1

                  AND ($2::TEXT IS NULL OR kg.status = $2)

                  AND ($3::TEXT IS NULL OR kg.severity = $3)

                ORDER BY

                    CASE kg.severity

                        WHEN 'critical' THEN 1

                        WHEN 'high' THEN 2

                        WHEN 'medium' THEN 3

                        ELSE 4

                    END,

                    kg.last_detected_at DESC

                LIMIT $4

                OFFSET $5;

            `,

            [

                organizationId,

                status ?? null,

                severity ?? null,

                safeLimit,

                offset

            ]

        );


        const countResult = await db.query(

            `

                SELECT COUNT(*)::INTEGER AS total

                FROM public.ticket_knowledge_gaps

                WHERE organization_id = $1

                  AND ($2::TEXT IS NULL OR status = $2)

                  AND ($3::TEXT IS NULL OR severity = $3);

            `,

            [

                organizationId,

                status ?? null,

                severity ?? null

            ]

        );


        const total = Number(
            countResult.rows[0].total
        );


        return {

            gaps: result.rows,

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

        detectKnowledgeGaps,

        getKnowledgeGaps

    };

};


// ============================================================
// PRODUCTION SERVICE
// ============================================================

const defaultService =
    createKnowledgeGapDetectionService();


export const detectTicketKnowledgeGaps =
    defaultService.detectKnowledgeGaps;


export const getTicketKnowledgeGaps =
    defaultService.getKnowledgeGaps;