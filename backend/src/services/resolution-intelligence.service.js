import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = [
    'owner',
    'admin'
];

const VALID_PERIODS = [
    7,
    30,
    90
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
            'Only organization owners and administrators can access resolution intelligence analytics.',
            403
        );

    }

};


const normalizeDays = days => {

    const parsed = Number.parseInt(days, 10);

    const safeDays = VALID_PERIODS.includes(parsed)
        ? parsed
        : 30;

    return safeDays;

};


const toNumber = value => {

    if (value === null || value === undefined) {

        return 0;

    }

    return Number(value);

};


// ============================================================
// RESOLUTION INTELLIGENCE ANALYTICS SERVICE
// ============================================================

export const createResolutionIntelligenceService = ({

    db = pool

} = {}) => {


    // ========================================================
    // 1. ORGANIZATION PERFORMANCE SUMMARY
    // ========================================================

    const getPerformanceSummary = async ({

        organizationId,

        role

    }) => {

        validateContext({
            organizationId,
            role
        });


        const result = await db.query(

            `

                SELECT

                    COUNT(*)::INTEGER
                        AS total_tickets,

                    COUNT(*) FILTER (

                        WHERE status IN (
                            'open',
                            'in_progress',
                            'pending'
                        )

                    )::INTEGER
                        AS open_tickets,

                    COUNT(*) FILTER (

                        WHERE status IN (
                            'resolved',
                            'closed'
                        )

                    )::INTEGER
                        AS resolved_tickets,

                    COUNT(*) FILTER (

                        WHERE status = 'closed'

                    )::INTEGER
                        AS closed_tickets,

                    COUNT(*) FILTER (

                        WHERE status = 'resolved'

                    )::INTEGER
                        AS currently_resolved_tickets,

                    COUNT(*) FILTER (

                        WHERE status IN (
                            'open',
                            'in_progress',
                            'pending'
                        )

                    )::INTEGER
                        AS unresolved_tickets

                FROM public.tickets

                WHERE organization_id = $1;

            `,

            [organizationId]

        );


        const row = result.rows[0];


        const totalTickets = toNumber(
            row.total_tickets
        );

        const resolvedTickets = toNumber(
            row.resolved_tickets
        );


        return {

            totalTickets,

            openTickets: toNumber(
                row.open_tickets
            ),

            resolvedTickets,

            closedTickets: toNumber(
                row.closed_tickets
            ),

            currentlyResolvedTickets: toNumber(
                row.currently_resolved_tickets
            ),

            unresolvedTickets: toNumber(
                row.unresolved_tickets
            ),

            resolutionRate: totalTickets > 0

                ? Number(
                    (
                        resolvedTickets /
                        totalTickets
                    ).toFixed(4)
                )

                : null

        };

    };


    // ========================================================
    // 2. FEEDBACK PERFORMANCE
    // ========================================================

    const getFeedbackAnalytics = async ({

        organizationId,

        role

    }) => {

        validateContext({
            organizationId,
            role
        });


        const result = await db.query(

            `

                SELECT

                    COUNT(*)::INTEGER
                        AS total_feedback,

                    COUNT(rating)::INTEGER
                        AS rating_count,

                    ROUND(
                        AVG(rating)::NUMERIC,
                        2
                    )
                        AS average_rating,

                    COUNT(*) FILTER (

                        WHERE rating >= 4

                    )::INTEGER
                        AS positive_feedback,

                    COUNT(*) FILTER (

                        WHERE rating <= 2

                    )::INTEGER
                        AS negative_feedback,

                    COUNT(suggestion_accepted)::INTEGER
                        AS suggestion_feedback_count,

                    COUNT(*) FILTER (

                        WHERE suggestion_accepted = TRUE

                    )::INTEGER
                        AS accepted_suggestions,

                    COUNT(resolution_successful)::INTEGER
                        AS resolution_feedback_count,

                    COUNT(*) FILTER (

                        WHERE resolution_successful = TRUE

                    )::INTEGER
                        AS successful_resolutions

                FROM public.ticket_feedback

                WHERE organization_id = $1;

            `,

            [organizationId]

        );


        const row = result.rows[0];


        const ratingCount = toNumber(
            row.rating_count
        );

        const suggestionCount = toNumber(
            row.suggestion_feedback_count
        );

        const outcomeCount = toNumber(
            row.resolution_feedback_count
        );


        return {

            totalFeedback: toNumber(
                row.total_feedback
            ),

            ratingCount,

            averageRating: row.average_rating === null
                ? null
                : Number(row.average_rating),

            positiveFeedback: toNumber(
                row.positive_feedback
            ),

            negativeFeedback: toNumber(
                row.negative_feedback
            ),

            positiveFeedbackRate: ratingCount > 0

                ? Number(
                    (
                        toNumber(row.positive_feedback) /
                        ratingCount
                    ).toFixed(4)
                )

                : null,

            suggestionFeedbackCount: suggestionCount,

            acceptedSuggestions: toNumber(
                row.accepted_suggestions
            ),

            suggestionAcceptanceRate: suggestionCount > 0

                ? Number(
                    (
                        toNumber(row.accepted_suggestions) /
                        suggestionCount
                    ).toFixed(4)
                )

                : null,

            resolutionFeedbackCount: outcomeCount,

            successfulResolutions: toNumber(
                row.successful_resolutions
            ),

            resolutionSuccessRate: outcomeCount > 0

                ? Number(
                    (
                        toNumber(row.successful_resolutions) /
                        outcomeCount
                    ).toFixed(4)
                )

                : null

        };

    };


    // ========================================================
    // 3. RESOLUTION SUGGESTION ANALYTICS
    // ========================================================

    const getSuggestionAnalytics = async ({

        organizationId,

        role

    }) => {

        validateContext({
            organizationId,
            role
        });


        const result = await db.query(

            `

                SELECT

                    COUNT(*)::INTEGER
                        AS total_suggestions,

                    COUNT(*) FILTER (

                        WHERE status = 'accepted'

                    )::INTEGER
                        AS accepted,

                    COUNT(*) FILTER (

                        WHERE status = 'rejected'

                    )::INTEGER
                        AS rejected,

                    COUNT(*) FILTER (

                        WHERE status = 'pending'

                    )::INTEGER
                        AS pending,

                    ROUND(
                        AVG(confidence_score)::NUMERIC,
                        4
                    )
                        AS average_confidence,

                    ROUND(
                        AVG(confidence_score) FILTER (

                            WHERE status = 'accepted'

                        )::NUMERIC,
                        4
                    )
                        AS accepted_average_confidence

                FROM public.ticket_resolution_suggestions

                WHERE organization_id = $1;

            `,

            [organizationId]

        );


        const row = result.rows[0];


        const total = toNumber(
            row.total_suggestions
        );

        const accepted = toNumber(
            row.accepted
        );

        const rejected = toNumber(
            row.rejected
        );


        const reviewed = accepted + rejected;


        return {

            totalSuggestions: total,

            accepted,

            rejected,

            pending: toNumber(
                row.pending
            ),

            reviewed,

            acceptanceRate: reviewed > 0

                ? Number(
                    (
                        accepted / reviewed
                    ).toFixed(4)
                )

                : null,

            averageConfidence:
                row.average_confidence === null
                    ? null
                    : Number(row.average_confidence),

            acceptedAverageConfidence:
                row.accepted_average_confidence === null
                    ? null
                    : Number(row.accepted_average_confidence)

        };

    };


    // ========================================================
    // 4. TICKET CLUSTER PERFORMANCE
    // ========================================================

    const getClusterAnalytics = async ({

        organizationId,

        role

    }) => {

        validateContext({
            organizationId,
            role
        });


        const result = await db.query(

            `

                SELECT

                    tc.id AS cluster_id,

                    tc.cluster_label,

                    tc.category,

                    tc.subcategory,

                    tc.ticket_count,

                    tc.open_ticket_count,

                    tc.resolved_ticket_count,

                    tc.average_classification_confidence,

                    COUNT(tf.id)::INTEGER
                        AS feedback_count,

                    ROUND(
                        AVG(tf.rating)::NUMERIC,
                        2
                    )
                        AS average_rating,

                    COUNT(tf.id) FILTER (

                        WHERE tf.resolution_successful = TRUE

                    )::INTEGER
                        AS successful_resolutions,

                    COUNT(tf.id) FILTER (

                        WHERE tf.resolution_successful IS NOT NULL

                    )::INTEGER
                        AS resolution_samples

                FROM public.ticket_clusters tc

                LEFT JOIN public.ticket_cluster_members tcm

                    ON tcm.cluster_id = tc.id

                   AND tcm.organization_id = tc.organization_id

                LEFT JOIN public.ticket_feedback tf

                    ON tf.ticket_id = tcm.ticket_id

                   AND tf.organization_id = tc.organization_id

                WHERE tc.organization_id = $1

                GROUP BY

                    tc.id,

                    tc.cluster_label,

                    tc.category,

                    tc.subcategory,

                    tc.ticket_count,

                    tc.open_ticket_count,

                    tc.resolved_ticket_count,

                    tc.average_classification_confidence

                ORDER BY

                    tc.ticket_count DESC,

                    tc.last_detected_at DESC

                LIMIT 20;

            `,

            [organizationId]

        );


        return result.rows.map(cluster => {

            const samples = toNumber(
                cluster.resolution_samples
            );

            return {

                clusterId: cluster.cluster_id,

                label: cluster.cluster_label,

                category: cluster.category,

                subcategory: cluster.subcategory,

                ticketCount: toNumber(
                    cluster.ticket_count
                ),

                openTickets: toNumber(
                    cluster.open_ticket_count
                ),

                resolvedTickets: toNumber(
                    cluster.resolved_ticket_count
                ),

                classificationConfidence:
                    cluster.average_classification_confidence === null
                        ? null
                        : Number(
                            cluster.average_classification_confidence
                        ),

                feedbackCount: toNumber(
                    cluster.feedback_count
                ),

                averageRating:
                    cluster.average_rating === null
                        ? null
                        : Number(cluster.average_rating),

                resolutionSuccessRate: samples > 0

                    ? Number(
                        (
                            toNumber(
                                cluster.successful_resolutions
                            ) / samples
                        ).toFixed(4)
                    )

                    : null

            };

        });

    };


    // ========================================================
    // 5. KNOWLEDGE GAP IMPACT ANALYTICS
    // ========================================================

    const getKnowledgeGapAnalytics = async ({

        organizationId,

        role

    }) => {

        validateContext({
            organizationId,
            role
        });


        const result = await db.query(

            `

                SELECT

                    COUNT(*)::INTEGER
                        AS total_gaps,

                    COUNT(*) FILTER (

                        WHERE status = 'open'

                    )::INTEGER
                        AS open_gaps,

                    COUNT(*) FILTER (

                        WHERE status = 'acknowledged'

                    )::INTEGER
                        AS acknowledged_gaps,

                    COUNT(*) FILTER (

                        WHERE status = 'resolved'

                    )::INTEGER
                        AS resolved_gaps,

                    COUNT(*) FILTER (

                        WHERE status = 'ignored'

                    )::INTEGER
                        AS ignored_gaps,

                    COUNT(*) FILTER (

                        WHERE severity = 'critical'

                    )::INTEGER
                        AS critical_gaps,

                    COUNT(*) FILTER (

                        WHERE severity = 'high'

                    )::INTEGER
                        AS high_gaps,

                    COALESCE(
                        SUM(ticket_count),
                        0
                    )::INTEGER
                        AS affected_tickets,

                    ROUND(
                        AVG(average_feedback_rating)::NUMERIC,
                        2
                    )
                        AS average_gap_feedback_rating

                FROM public.ticket_knowledge_gaps

                WHERE organization_id = $1;

            `,

            [organizationId]

        );


        const row = result.rows[0];


        return {

            totalGaps: toNumber(
                row.total_gaps
            ),

            openGaps: toNumber(
                row.open_gaps
            ),

            acknowledgedGaps: toNumber(
                row.acknowledged_gaps
            ),

            resolvedGaps: toNumber(
                row.resolved_gaps
            ),

            ignoredGaps: toNumber(
                row.ignored_gaps
            ),

            criticalGaps: toNumber(
                row.critical_gaps
            ),

            highGaps: toNumber(
                row.high_gaps
            ),

            affectedTickets: toNumber(
                row.affected_tickets
            ),

            averageFeedbackRating:
                row.average_gap_feedback_rating === null
                    ? null
                    : Number(
                        row.average_gap_feedback_rating
                    )

        };

    };


    // ========================================================
    // 6. DAILY FEEDBACK AND SUGGESTION TRENDS
    // ========================================================

    const getResolutionTrends = async ({

        organizationId,

        role,

        days = 30

    }) => {

        validateContext({
            organizationId,
            role
        });


        const safeDays = normalizeDays(days);


        const result = await db.query(

            `

                WITH date_range AS (

                    SELECT generate_series(

                        CURRENT_DATE - ($2::INTEGER - 1),

                        CURRENT_DATE,

                        INTERVAL '1 day'

                    )::DATE AS report_date

                ),

                feedback_daily AS (

                    SELECT

                        created_at::DATE AS report_date,

                        COUNT(*)::INTEGER AS feedback_count,

                        ROUND(
                            AVG(rating)::NUMERIC,
                            2
                        ) AS average_rating,

                        COUNT(*) FILTER (

                            WHERE resolution_successful = TRUE

                        )::INTEGER AS successful_resolutions,

                        COUNT(resolution_successful)::INTEGER
                            AS resolution_samples

                    FROM public.ticket_feedback

                    WHERE organization_id = $1

                      AND created_at >=
                          CURRENT_DATE - ($2::INTEGER - 1)

                    GROUP BY created_at::DATE

                ),

                suggestion_daily AS (

                    SELECT

                        reviewed_at::DATE AS report_date,

                        COUNT(*) FILTER (

                            WHERE status = 'accepted'

                        )::INTEGER AS accepted,

                        COUNT(*) FILTER (

                            WHERE status = 'rejected'

                        )::INTEGER AS rejected

                    FROM public.ticket_resolution_suggestions

                    WHERE organization_id = $1

                      AND reviewed_at IS NOT NULL

                      AND reviewed_at >=
                          CURRENT_DATE - ($2::INTEGER - 1)

                    GROUP BY reviewed_at::DATE

                )

                SELECT

                    dr.report_date,

                    COALESCE(
                        fd.feedback_count,
                        0
                    )::INTEGER AS feedback_count,

                    fd.average_rating,

                    COALESCE(
                        fd.successful_resolutions,
                        0
                    )::INTEGER AS successful_resolutions,

                    COALESCE(
                        fd.resolution_samples,
                        0
                    )::INTEGER AS resolution_samples,

                    COALESCE(
                        sd.accepted,
                        0
                    )::INTEGER AS accepted_suggestions,

                    COALESCE(
                        sd.rejected,
                        0
                    )::INTEGER AS rejected_suggestions

                FROM date_range dr

                LEFT JOIN feedback_daily fd

                    ON fd.report_date = dr.report_date

                LEFT JOIN suggestion_daily sd

                    ON sd.report_date = dr.report_date

                ORDER BY dr.report_date ASC;

            `,

            [

                organizationId,

                safeDays

            ]

        );


        return {

            periodDays: safeDays,

            trends: result.rows.map(row => ({

                date: row.report_date,

                feedbackCount: toNumber(
                    row.feedback_count
                ),

                averageRating:
                    row.average_rating === null
                        ? null
                        : Number(row.average_rating),

                successfulResolutions: toNumber(
                    row.successful_resolutions
                ),

                resolutionSamples: toNumber(
                    row.resolution_samples
                ),

                acceptedSuggestions: toNumber(
                    row.accepted_suggestions
                ),

                rejectedSuggestions: toNumber(
                    row.rejected_suggestions
                )

            }))

        };

    };


    // ========================================================
    // 7. COMBINED RESOLUTION INTELLIGENCE REPORT
    // ========================================================

    const getResolutionIntelligence = async ({

        organizationId,

        role,

        days = 30

    }) => {

        validateContext({
            organizationId,
            role
        });


        const [

            performance,

            feedback,

            suggestions,

            clusters,

            knowledgeGaps,

            trends

        ] = await Promise.all([

            getPerformanceSummary({
                organizationId,
                role
            }),

            getFeedbackAnalytics({
                organizationId,
                role
            }),

            getSuggestionAnalytics({
                organizationId,
                role
            }),

            getClusterAnalytics({
                organizationId,
                role
            }),

            getKnowledgeGapAnalytics({
                organizationId,
                role
            }),

            getResolutionTrends({
                organizationId,
                role,
                days
            })

        ]);


        return {

            organizationId,

            generatedAt: new Date().toISOString(),

            periodDays: trends.periodDays,

            overview: {

                performance,

                feedback,

                suggestions,

                knowledgeGaps

            },

            clusterPerformance: clusters,

            trends: trends.trends,

            dataSources: [

                'tickets',

                'ticket_feedback',

                'ticket_resolution_suggestions',

                'ticket_clusters',

                'ticket_cluster_members',

                'ticket_knowledge_gaps',

                'organization_learning_metrics'

            ]

        };

    };


    return {

        getPerformanceSummary,

        getFeedbackAnalytics,

        getSuggestionAnalytics,

        getClusterAnalytics,

        getKnowledgeGapAnalytics,

        getResolutionTrends,

        getResolutionIntelligence

    };

};


// ============================================================
// PRODUCTION SERVICE
// ============================================================

const defaultService =
    createResolutionIntelligenceService();


export const getResolutionPerformanceSummary =
    defaultService.getPerformanceSummary;


export const getResolutionFeedbackAnalytics =
    defaultService.getFeedbackAnalytics;


export const getResolutionSuggestionAnalytics =
    defaultService.getSuggestionAnalytics;


export const getResolutionClusterAnalytics =
    defaultService.getClusterAnalytics;


export const getResolutionKnowledgeGapAnalytics =
    defaultService.getKnowledgeGapAnalytics;


export const getResolutionTrends =
    defaultService.getResolutionTrends;


export const getResolutionIntelligence =
    defaultService.getResolutionIntelligence;