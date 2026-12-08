import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = [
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
            'Only organization owners and administrators can rebuild ticket clusters.',
            403
        );

    }

};


// ============================================================
// TICKET CLUSTERING SERVICE
// ============================================================

export const createTicketClusteringService = ({
    db = pool
} = {}) => {


    // ========================================================
    // 1. REBUILD ORGANIZATION CLUSTERS
    // ========================================================

    const rebuildClusters = async ({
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
            // STEP 1: EXTRACT NORMALIZED TICKET PATTERNS
            // ------------------------------------------------

            const result = await client.query(

                `
                    WITH ticket_tokens AS (

                        SELECT

                            t.id AS ticket_id,

                            t.organization_id,

                            t.category,

                            t.subcategory,

                            t.title,

                            t.status,

                            t.classification_confidence,

                            ARRAY(

                                SELECT DISTINCT token

                                FROM regexp_split_to_table(

                                    LOWER(

                                        CONCAT_WS(

                                            ' ',

                                            t.category,

                                            t.subcategory,

                                            t.title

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
                                      'unable',
                                      'issue',
                                      'problem',
                                      'customer'

                                  )

                                ORDER BY token

                            ) AS normalized_tokens

                        FROM public.tickets t

                        WHERE t.organization_id = $1

                          AND t.title IS NOT NULL

                    ),

                    normalized_tickets AS (

                        SELECT

                            ticket_id,

                            organization_id,

                            category,

                            subcategory,

                            title,

                            status,

                            classification_confidence,

                            ARRAY_TO_STRING(

                                normalized_tokens,

                                ' '

                            ) AS normalized_pattern

                        FROM ticket_tokens

                    ),

                    grouped_tickets AS (

                        SELECT

                            organization_id,

                            COALESCE(

                                NULLIF(LOWER(TRIM(category)), ''),

                                'uncategorized'

                            ) AS normalized_category,

                            COALESCE(

                                NULLIF(LOWER(TRIM(subcategory)), ''),

                                'general'

                            ) AS normalized_subcategory,

                            normalized_pattern,

                            COUNT(*)::INTEGER AS ticket_count,

                            COUNT(*) FILTER (

                                WHERE status IN (

                                    'open',

                                    'in_progress',

                                    'pending'

                                )

                            )::INTEGER AS open_ticket_count,

                            COUNT(*) FILTER (

                                WHERE status IN (

                                    'resolved',

                                    'closed'

                                )

                            )::INTEGER AS resolved_ticket_count,

                            AVG(

                                classification_confidence

                            ) AS average_confidence,

                            MIN(ticket_id::TEXT) AS representative_ticket_id,

                            ARRAY_AGG(ticket_id) AS ticket_ids,

                            MAX(title) AS cluster_label,

                            MIN(NOW()) AS first_detected_at,

                            MAX(NOW()) AS last_detected_at

                        FROM normalized_tickets

                        WHERE normalized_pattern <> ''

                        GROUP BY

                            organization_id,

                            normalized_category,

                            normalized_subcategory,

                            normalized_pattern

                        HAVING COUNT(*) >= 2

                    )

                    SELECT *

                    FROM grouped_tickets;

                `,

                [organizationId]

            );


            // ------------------------------------------------
            // STEP 2: REMOVE OLD MEMBERSHIP
            // ------------------------------------------------

            await client.query(

                `

                    DELETE FROM public.ticket_cluster_members

                    WHERE organization_id = $1;

                `,

                [organizationId]

            );


            // ------------------------------------------------
            // STEP 3: UPSERT CLUSTERS
            // ------------------------------------------------

            let totalClusteredTickets = 0;

            for (const cluster of result.rows) {

                const clusterKey =

                    `${cluster.normalized_category}:` +

                    `${cluster.normalized_subcategory}:` +

                    `${cluster.normalized_pattern}`;


                const clusterResult = await client.query(

                    `

                        INSERT INTO public.ticket_clusters (

                            organization_id,

                            cluster_key,

                            category,

                            subcategory,

                            cluster_label,

                            ticket_count,

                            open_ticket_count,

                            resolved_ticket_count,

                            average_classification_confidence,

                            last_detected_at,

                            last_rebuilt_at,

                            updated_at,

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

                            NOW(),

                            NOW(),

                            NOW(),

                            $10::JSONB

                        )

                        ON CONFLICT (

                            organization_id,

                            cluster_key

                        )

                        DO UPDATE SET

                            category = EXCLUDED.category,

                            subcategory = EXCLUDED.subcategory,

                            cluster_label = EXCLUDED.cluster_label,

                            ticket_count = EXCLUDED.ticket_count,

                            open_ticket_count = EXCLUDED.open_ticket_count,

                            resolved_ticket_count = EXCLUDED.resolved_ticket_count,

                            average_classification_confidence =
                                EXCLUDED.average_classification_confidence,

                            last_detected_at = NOW(),

                            last_rebuilt_at = NOW(),

                            updated_at = NOW(),

                            metadata = EXCLUDED.metadata

                        RETURNING id;

                    `,

                    [

                        organizationId,

                        clusterKey,

                        cluster.normalized_category,

                        cluster.normalized_subcategory,

                        cluster.cluster_label,

                        cluster.ticket_count,

                        cluster.open_ticket_count,

                        cluster.resolved_ticket_count,

                        cluster.average_confidence,

                        JSON.stringify({

                            normalizedPattern:
                                cluster.normalized_pattern,

                            representativeTicketId:
                                cluster.representative_ticket_id

                        })

                    ]

                );


                const clusterId =
                    clusterResult.rows[0].id;


                // --------------------------------------------
                // STEP 4: INSERT CLUSTER MEMBERS
                // --------------------------------------------

                for (const ticketId of cluster.ticket_ids) {

                    await client.query(

                        `

                            INSERT INTO public.ticket_cluster_members (

                                organization_id,

                                cluster_id,

                                ticket_id,

                                similarity_score

                            )

                            VALUES (

                                $1,

                                $2,

                                $3,

                                1.0000

                            )

                            ON CONFLICT (ticket_id)

                            DO UPDATE SET

                                organization_id = EXCLUDED.organization_id,

                                cluster_id = EXCLUDED.cluster_id,

                                similarity_score = EXCLUDED.similarity_score,

                                assigned_at = NOW();

                        `,

                        [

                            organizationId,

                            clusterId,

                            ticketId

                        ]

                    );

                }


                totalClusteredTickets +=
                    cluster.ticket_count;

            }


            // ------------------------------------------------
            // STEP 5: REMOVE EMPTY CLUSTERS
            // ------------------------------------------------

            await client.query(

                `

                    DELETE FROM public.ticket_clusters tc

                    WHERE tc.organization_id = $1

                      AND NOT EXISTS (

                          SELECT 1

                          FROM public.ticket_cluster_members tcm

                          WHERE tcm.cluster_id = tc.id

                      );

                `,

                [organizationId]

            );


            await client.query('COMMIT');


            return {

                success: true,

                organizationId,

                clustersCreatedOrUpdated:
                    result.rowCount,

                totalClusteredTickets,

                unclusteredTickets:
                    null,

                rebuiltAt: new Date().toISOString()

            };

        } catch (error) {

            await client.query('ROLLBACK');

            throw error;

        } finally {

            client.release();

        }

    };


    // ========================================================
    // 2. GET ORGANIZATION CLUSTERS
    // ========================================================

    const getClusters = async ({
        organizationId,
        role,
        page = 1,
        limit = 20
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

        const offset =
            (safePage - 1) * safeLimit;


        const [clusterResult, countResult] =
            await Promise.all([

                db.query(

                    `

                        SELECT

                            tc.id,

                            tc.organization_id,

                            tc.cluster_key,

                            tc.category,

                            tc.subcategory,

                            tc.cluster_label,

                            tc.ticket_count,

                            tc.open_ticket_count,

                            tc.resolved_ticket_count,

                            tc.average_classification_confidence,

                            tc.first_detected_at,

                            tc.last_detected_at,

                            tc.last_rebuilt_at,

                            tc.created_at,

                            tc.updated_at

                        FROM public.ticket_clusters tc

                        WHERE tc.organization_id = $1

                        ORDER BY

                            tc.ticket_count DESC,

                            tc.last_detected_at DESC

                        LIMIT $2

                        OFFSET $3;

                    `,

                    [

                        organizationId,

                        safeLimit,

                        offset

                    ]

                ),


                db.query(

                    `

                        SELECT COUNT(*)::INTEGER AS total

                        FROM public.ticket_clusters

                        WHERE organization_id = $1;

                    `,

                    [organizationId]

                )

            ]);


        const total =
            countResult.rows[0].total;


        return {

            clusters: clusterResult.rows,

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
    // 3. GET CLUSTER TICKETS
    // ========================================================

    const getClusterTickets = async ({
        organizationId,
        role,
        clusterId
    }) => {

        validateContext({
            organizationId,
            role
        });


        if (!UUID_REGEX.test(clusterId ?? '')) {

            throw createError(
                'Invalid cluster ID.',
                400
            );

        }


        const result = await db.query(

            `

                SELECT

                    t.id,

                    t.title,

                    t.category,

                    t.subcategory,

                    t.status,

                    t.priority,

                    t.severity,

                    t.classification_confidence,

                    t.created_at,

                    tcm.similarity_score,

                    tcm.assigned_at

                FROM public.ticket_cluster_members tcm

                INNER JOIN public.tickets t

                    ON t.id = tcm.ticket_id

                   AND t.organization_id = tcm.organization_id

                WHERE tcm.organization_id = $1

                  AND tcm.cluster_id = $2

                ORDER BY t.created_at DESC;

            `,

            [

                organizationId,

                clusterId

            ]

        );


        return {

            tickets: result.rows,

            total: result.rowCount

        };

    };


    return {

        rebuildClusters,

        getClusters,

        getClusterTickets

    };

};


const defaultService =
    createTicketClusteringService();


export const rebuildTicketClusters =
    defaultService.rebuildClusters;


export const getTicketClusters =
    defaultService.getClusters;


export const getTicketClusterTickets =
    defaultService.getClusterTickets;