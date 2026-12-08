import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createFeedbackLearningService
} from './feedback-learning.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';


const createMockDatabase = () => {

    const calls = [];

    const client = {

        query: async (sql, values = []) => {

            calls.push({
                sql,
                values
            });


            if (

                sql.includes('GROUP BY feedback_type')

            ) {

                return {

                    rowCount: 2,

                    rows: [

                        {

                            feedback_type:
                                'resolution_quality',

                            total_feedback_count: 10,

                            rating_count: 10,

                            average_rating: '4.50',

                            positive_rating_count: 8,

                            suggestion_count: 0,

                            accepted_suggestion_count: 0,

                            outcome_sample_count: 8,

                            successful_resolution_count: 7,

                            last_feedback_at:
                                '2026-12-08T10:00:00Z'

                        },

                        {

                            feedback_type:
                                'suggestion_outcome',

                            total_feedback_count: 5,

                            rating_count: 0,

                            average_rating: null,

                            positive_rating_count: 0,

                            suggestion_count: 5,

                            accepted_suggestion_count: 4,

                            outcome_sample_count: 5,

                            successful_resolution_count: 4,

                            last_feedback_at:
                                '2026-12-08T10:00:00Z'

                        }

                    ]

                };

            }


            if (

                sql.includes(
                    'INSERT INTO public.organization_learning_metrics'
                )

            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            id:
                                '22222222-2222-4222-8222-222222222222',

                            organization_id: ORGANIZATION_ID,

                            feedback_type: values[1],

                            total_feedback_count: values[2],

                            learning_score: values[12],

                            learning_confidence: values[13]

                        }

                    ]

                };

            }


            if (

                sql.includes(
                    'DELETE FROM public.organization_learning_metrics'
                )

            ) {

                return {

                    rowCount: 0,

                    rows: []

                };

            }


            return {

                rowCount: 0,

                rows: []

            };

        },

        release: () => {}

    };


    return {

        calls,

        connect: async () => client,

        query: async (sql, values = []) => {

            calls.push({
                sql,
                values
            });


            if (sql.includes('FROM public.organization_learning_metrics')) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            feedback_type: 'resolution_quality',

                            total_feedback_count: 10,

                            learning_score: 0.85

                        }

                    ]

                };

            }


            return {

                rowCount: 0,

                rows: []

            };

        }

    };

};


const validContext = {

    organizationId: ORGANIZATION_ID,

    role: 'owner'

};


// ============================================================
// 1. REBUILD LEARNING METRICS
// ============================================================

test(

    'rebuilds organization learning metrics successfully',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        const result = await service.rebuildLearningMetrics(

            validContext

        );


        assert.equal(result.success, true);

        assert.equal(result.categoriesProcessed, 2);

        assert.equal(result.totalFeedbackProcessed, 15);

        assert.equal(result.metrics.length, 2);

    }

);


// ============================================================
// 2. INVALID ORGANIZATION
// ============================================================

test(

    'rejects invalid organization IDs',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        await assert.rejects(

            () => service.rebuildLearningMetrics({

                organizationId: 'invalid',

                role: 'owner'

            }),

            {
                statusCode: 400
            }

        );

        assert.equal(db.calls.length, 0);

    }

);


// ============================================================
// 3. ROLE VALIDATION
// ============================================================

test(

    'rejects support agents from organization-wide learning',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        await assert.rejects(

            () => service.rebuildLearningMetrics({

                ...validContext,

                role: 'support_agent'

            }),

            {
                statusCode: 403
            }

        );

        assert.equal(db.calls.length, 0);

    }

);


// ============================================================
// 4. ADMIN ACCESS
// ============================================================

test(

    'allows organization administrators to rebuild metrics',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        const result = await service.rebuildLearningMetrics({

            organizationId: ORGANIZATION_ID,

            role: 'admin'

        });


        assert.equal(result.success, true);

    }

);


// ============================================================
// 5. TRANSACTION COMMIT
// ============================================================

test(

    'commits learning metric recalculation',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        await service.rebuildLearningMetrics(validContext);


        assert.ok(

            db.calls.some(call =>
                call.sql === 'BEGIN'
            )

        );


        assert.ok(

            db.calls.some(call =>
                call.sql === 'COMMIT'
            )

        );

    }

);


// ============================================================
// 6. UPSERT
// ============================================================

test(

    'persists aggregated metrics using an upsert',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        await service.rebuildLearningMetrics(validContext);


        assert.ok(

            db.calls.some(call =>

                call.sql.includes(
                    'INSERT INTO public.organization_learning_metrics'
                ) &&

                call.sql.includes('ON CONFLICT')

            )

        );

    }

);


// ============================================================
// 7. ROLLBACK
// ============================================================

test(

    'rolls back when learning metric persistence fails',

    async () => {

        const calls = [];

        const client = {

            query: async (sql) => {

                calls.push(sql);


                if (sql.includes('GROUP BY feedback_type')) {

                    return {

                        rowCount: 1,

                        rows: [

                            {

                                feedback_type:
                                    'resolution_quality',

                                total_feedback_count: 5,

                                rating_count: 5,

                                average_rating: '4.0',

                                positive_rating_count: 4,

                                suggestion_count: 0,

                                accepted_suggestion_count: 0,

                                outcome_sample_count: 0,

                                successful_resolution_count: 0,

                                last_feedback_at: null

                            }

                        ]

                    };

                }


                if (sql.includes('INSERT INTO public.organization_learning_metrics')) {

                    throw new Error(
                        'Learning persistence failed.'
                    );

                }


                return {

                    rowCount: 0,

                    rows: []

                };

            },

            release: () => {}

        };


        const db = {

            connect: async () => client

        };


        const service =
            createFeedbackLearningService({ db });


        await assert.rejects(

            () => service.rebuildLearningMetrics(validContext),

            /Learning persistence failed/

        );


        assert.ok(calls.includes('BEGIN'));

        assert.ok(calls.includes('ROLLBACK'));

    }

);


// ============================================================
// 8. METRIC RETRIEVAL
// ============================================================

test(

    'retrieves organization learning metrics',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        const result = await service.getLearningMetrics(

            validContext

        );


        assert.equal(result.metrics.length, 1);

        assert.equal(result.summary.categoriesTracked, 1);

        assert.equal(result.summary.totalFeedback, 10);

    }

);


// ============================================================
// 9. FEEDBACK TYPE FILTER VALIDATION
// ============================================================

test(

    'rejects invalid feedback type filters',

    async () => {

        const db = createMockDatabase();

        const service =
            createFeedbackLearningService({ db });


        await assert.rejects(

            () => service.getLearningMetrics({

                ...validContext,

                feedbackType: 'unknown'

            }),

            {
                statusCode: 400
            }

        );

    }

);


// ============================================================
// 10. EMPTY METRIC RETRIEVAL
// ============================================================

test(

    'handles empty learning metric results',

    async () => {

        const db = createMockDatabase();

        db.query = async () => ({

            rowCount: 0,

            rows: []

        });


        const service =
            createFeedbackLearningService({ db });


        const result = await service.getLearningMetrics(

            validContext

        );


        assert.equal(result.metrics.length, 0);

        assert.equal(result.summary.categoriesTracked, 0);

        assert.equal(result.summary.totalFeedback, 0);

        assert.equal(result.summary.averageLearningScore, null);

    }

);