import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = [
    'owner',
    'admin'
];

const FEEDBACK_TYPES = [
    'resolution_quality',
    'suggestion_helpfulness',
    'suggestion_outcome',
    'general'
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
            'Only organization owners and administrators can access the learning engine.',
            403
        );

    }

};


// ============================================================
// LEARNING SCORE CALCULATION
// ============================================================

const calculateLearningScore = ({

    averageRating,

    suggestionAcceptanceRate,

    resolutionSuccessRate

}) => {

    const signals = [];


    if (averageRating !== null) {

        signals.push({

            value: (averageRating - 1) / 4,

            weight: 0.40

        });

    }


    if (suggestionAcceptanceRate !== null) {

        signals.push({

            value: suggestionAcceptanceRate,

            weight: 0.30

        });

    }


    if (resolutionSuccessRate !== null) {

        signals.push({

            value: resolutionSuccessRate,

            weight: 0.30

        });

    }


    if (signals.length === 0) {

        return null;

    }


    const totalWeight = signals.reduce(

        (sum, signal) => sum + signal.weight,

        0

    );


    const weightedScore = signals.reduce(

        (sum, signal) =>

            sum + signal.value * signal.weight,

        0

    );


    return Number(

        (weightedScore / totalWeight).toFixed(4)

    );

};


// ============================================================
// LEARNING CONFIDENCE
// ============================================================

const calculateConfidence = (sampleCount) => {

    if (sampleCount < 5) {

        return 'insufficient_data';

    }

    if (sampleCount < 15) {

        return 'low';

    }

    if (sampleCount < 50) {

        return 'medium';

    }

    return 'high';

};


// ============================================================
// SERVICE
// ============================================================

export const createFeedbackLearningService = ({

    db = pool

} = {}) => {


    // ========================================================
    // 1. REBUILD ORGANIZATION LEARNING METRICS
    // ========================================================

    const rebuildLearningMetrics = async ({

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
            // AGGREGATE ORIGINAL FEEDBACK
            // ------------------------------------------------

            const aggregateResult = await client.query(

                `

                    SELECT

                        feedback_type,

                        COUNT(*)::INTEGER
                            AS total_feedback_count,

                        COUNT(rating)::INTEGER
                            AS rating_count,

                        AVG(rating)
                            AS average_rating,

                        COUNT(*) FILTER (

                            WHERE rating >= 4

                        )::INTEGER
                            AS positive_rating_count,

                        COUNT(suggestion_accepted)::INTEGER
                            AS suggestion_count,

                        COUNT(*) FILTER (

                            WHERE suggestion_accepted = TRUE

                        )::INTEGER
                            AS accepted_suggestion_count,

                        COUNT(resolution_successful)::INTEGER
                            AS outcome_sample_count,

                        COUNT(*) FILTER (

                            WHERE resolution_successful = TRUE

                        )::INTEGER
                            AS successful_resolution_count,

                        MAX(created_at)
                            AS last_feedback_at

                    FROM public.ticket_feedback

                    WHERE organization_id = $1

                    GROUP BY feedback_type

                    ORDER BY feedback_type;

                `,

                [

                    organizationId

                ]

            );


            const metrics = [];


            // ------------------------------------------------
            // CALCULATE AND PERSIST EACH FEEDBACK CATEGORY
            // ------------------------------------------------

            for (const row of aggregateResult.rows) {

                const totalFeedbackCount = Number(

                    row.total_feedback_count

                );


                const ratingCount = Number(

                    row.rating_count

                );


                const averageRating =

                    row.average_rating === null

                        ? null

                        : Number(

                            Number(
                                row.average_rating
                            ).toFixed(2)

                        );


                const positiveRatingCount = Number(

                    row.positive_rating_count

                );


                const suggestionCount = Number(

                    row.suggestion_count

                );


                const acceptedSuggestionCount = Number(

                    row.accepted_suggestion_count

                );


                const outcomeSampleCount = Number(

                    row.outcome_sample_count

                );


                const successfulResolutionCount = Number(

                    row.successful_resolution_count

                );


                const suggestionAcceptanceRate =

                    suggestionCount > 0

                        ? Number(

                            (

                                acceptedSuggestionCount /

                                suggestionCount

                            ).toFixed(4)

                        )

                        : null;


                const resolutionSuccessRate =

                    outcomeSampleCount > 0

                        ? Number(

                            (

                                successfulResolutionCount /

                                outcomeSampleCount

                            ).toFixed(4)

                        )

                        : null;


                const learningScore = calculateLearningScore({

                    averageRating,

                    suggestionAcceptanceRate,

                    resolutionSuccessRate

                });


                const learningConfidence = calculateConfidence(

                    Math.max(

                        ratingCount,

                        suggestionCount,

                        outcomeSampleCount

                    )

                );


                const metadata = {

                    calculationMethod:
                        'weighted_feedback_aggregation',

                    scoreWeights: {

                        rating: 0.40,

                        suggestionAcceptance: 0.30,

                        resolutionSuccess: 0.30

                    },

                    normalizedRating:
                        averageRating === null

                            ? null

                            : (averageRating - 1) / 4,

                    calculatedAt:
                        new Date().toISOString()

                };


                const persisted = await client.query(

                    `

                        INSERT INTO public.organization_learning_metrics (

                            organization_id,

                            feedback_type,

                            total_feedback_count,

                            rating_count,

                            average_rating,

                            positive_rating_count,

                            suggestion_count,

                            accepted_suggestion_count,

                            suggestion_acceptance_rate,

                            outcome_sample_count,

                            successful_resolution_count,

                            resolution_success_rate,

                            learning_score,

                            learning_confidence,

                            last_feedback_at,

                            calculated_at,

                            metadata

                        )

                        VALUES (

                            $1, $2, $3, $4, $5,

                            $6, $7, $8, $9, $10,

                            $11, $12, $13, $14,

                            $15, NOW(), $16::JSONB

                        )

                        ON CONFLICT (

                            organization_id,

                            feedback_type

                        )

                        DO UPDATE SET

                            total_feedback_count =
                                EXCLUDED.total_feedback_count,

                            rating_count =
                                EXCLUDED.rating_count,

                            average_rating =
                                EXCLUDED.average_rating,

                            positive_rating_count =
                                EXCLUDED.positive_rating_count,

                            suggestion_count =
                                EXCLUDED.suggestion_count,

                            accepted_suggestion_count =
                                EXCLUDED.accepted_suggestion_count,

                            suggestion_acceptance_rate =
                                EXCLUDED.suggestion_acceptance_rate,

                            outcome_sample_count =
                                EXCLUDED.outcome_sample_count,

                            successful_resolution_count =
                                EXCLUDED.successful_resolution_count,

                            resolution_success_rate =
                                EXCLUDED.resolution_success_rate,

                            learning_score =
                                EXCLUDED.learning_score,

                            learning_confidence =
                                EXCLUDED.learning_confidence,

                            last_feedback_at =
                                EXCLUDED.last_feedback_at,

                            calculated_at = NOW(),

                            metadata = EXCLUDED.metadata

                        RETURNING *;

                    `,

                    [

                        organizationId,

                        row.feedback_type,

                        totalFeedbackCount,

                        ratingCount,

                        averageRating,

                        positiveRatingCount,

                        suggestionCount,

                        acceptedSuggestionCount,

                        suggestionAcceptanceRate,

                        outcomeSampleCount,

                        successfulResolutionCount,

                        resolutionSuccessRate,

                        learningScore,

                        learningConfidence,

                        row.last_feedback_at,

                        JSON.stringify(metadata)

                    ]

                );


                metrics.push(persisted.rows[0]);

            }


            // ------------------------------------------------
            // REMOVE STALE METRIC CATEGORIES
            // ------------------------------------------------

            await client.query(

                `

                    DELETE FROM public.organization_learning_metrics

                    WHERE organization_id = $1

                      AND NOT EXISTS (

                          SELECT 1

                          FROM public.ticket_feedback tf

                          WHERE tf.organization_id = $1

                            AND tf.feedback_type =
                                organization_learning_metrics.feedback_type

                      );

                `,

                [

                    organizationId

                ]

            );


            await client.query('COMMIT');


            return {

                success: true,

                organizationId,

                categoriesProcessed: metrics.length,

                totalFeedbackProcessed: metrics.reduce(

                    (sum, metric) =>

                        sum + Number(
                            metric.total_feedback_count
                        ),

                    0

                ),

                metrics,

                calculatedAt: new Date().toISOString()

            };


        } catch (error) {

            await client.query('ROLLBACK');

            throw error;

        } finally {

            client.release();

        }

    };


    // ========================================================
    // 2. GET ORGANIZATION LEARNING METRICS
    // ========================================================

    const getLearningMetrics = async ({

        organizationId,

        role,

        feedbackType

    }) => {

        validateContext({

            organizationId,

            role

        });


        if (

            feedbackType &&

            !FEEDBACK_TYPES.includes(feedbackType)

        ) {

            throw createError(

                'Invalid feedback type.',

                400

            );

        }


        const result = await db.query(

            `

                SELECT

                    id,

                    organization_id,

                    feedback_type,

                    total_feedback_count,

                    rating_count,

                    average_rating,

                    positive_rating_count,

                    suggestion_count,

                    accepted_suggestion_count,

                    suggestion_acceptance_rate,

                    outcome_sample_count,

                    successful_resolution_count,

                    resolution_success_rate,

                    learning_score,

                    learning_confidence,

                    last_feedback_at,

                    calculated_at,

                    metadata

                FROM public.organization_learning_metrics

                WHERE organization_id = $1

                  AND (

                      $2::TEXT IS NULL

                      OR feedback_type = $2

                  )

                ORDER BY

                    learning_score DESC NULLS LAST,

                    total_feedback_count DESC;

            `,

            [

                organizationId,

                feedbackType ?? null

            ]

        );


        const totalFeedback = result.rows.reduce(

            (sum, metric) =>

                sum + Number(
                    metric.total_feedback_count
                ),

            0

        );


        return {

            organizationId,

            metrics: result.rows,

            summary: {

                categoriesTracked: result.rows.length,

                totalFeedback,

                averageLearningScore:

                    result.rows.length > 0

                        ? Number(

                            (

                                result.rows.reduce(

                                    (sum, metric) =>

                                        sum + (

                                            metric.learning_score === null

                                                ? 0

                                                : Number(
                                                    metric.learning_score
                                                )

                                        ),

                                    0

                                ) /

                                result.rows.filter(

                                    metric =>

                                        metric.learning_score !== null

                                ).length || 1

                            ).toFixed(4)

                        )

                        : null

            }

        };

    };


    return {

        rebuildLearningMetrics,

        getLearningMetrics

    };

};


// ============================================================
// PRODUCTION SERVICE
// ============================================================

const defaultService =

    createFeedbackLearningService();


export const rebuildOrganizationLearningMetrics =

    defaultService.rebuildLearningMetrics;


export const getOrganizationLearningMetrics =

    defaultService.getLearningMetrics;