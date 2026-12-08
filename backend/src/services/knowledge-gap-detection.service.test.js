import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createKnowledgeGapDetectionService
} from './knowledge-gap-detection.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const CLUSTER_ID =
    '22222222-2222-4222-8222-222222222222';

const GAP_ID =
    '33333333-3333-4333-8333-333333333333';


const validContext = {

    organizationId: ORGANIZATION_ID,

    role: 'owner'

};


const createMockDatabase = () => {

    const calls = [];

    const client = {

        query: async (sql, values = []) => {

            calls.push({
                sql,
                values
            });


            if (
                sql.includes('WITH cluster_signals')
            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            cluster_id: CLUSTER_ID,

                            organization_id: ORGANIZATION_ID,

                            cluster_label:
                                'Payment checkout failure',

                            category: 'payment',

                            subcategory: 'checkout',

                            ticket_count: 5,

                            analyzed_ticket_count: 5,

                            average_feedback_rating: 2.2,

                            feedback_sample_count: 4,

                            resolution_success_rate: 0.25,

                            matching_chunk_count: 0,

                            matching_document_count: 0,

                            available_document_count: 2

                        }

                    ]

                };

            }


            if (
                sql.includes('INSERT INTO public.ticket_knowledge_gaps')
            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            id: GAP_ID,

                            cluster_id: CLUSTER_ID,

                            gap_type: 'no_knowledge_match',

                            severity: 'high',

                            status: 'open'

                        }

                    ]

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

        query: client.query

    };

};


// ============================================================
// 1. SUCCESSFUL DETECTION
// ============================================================

test(

    'detects knowledge gaps successfully',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });

        const result =
            await service.detectKnowledgeGaps(validContext);


        assert.equal(result.success, true);

        assert.equal(result.clustersAnalyzed, 1);

        assert.equal(result.gapsDetected, 1);

        assert.equal(
            result.gaps[0].gap_type,
            'no_knowledge_match'
        );

    }

);


// ============================================================
// 2. ORGANIZATION VALIDATION
// ============================================================

test(

    'rejects invalid organization IDs',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });


        await assert.rejects(

            () => service.detectKnowledgeGaps({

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

    'rejects support agents from organization-wide detection',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });


        await assert.rejects(

            () => service.detectKnowledgeGaps({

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
// 4. TRANSACTION
// ============================================================

test(

    'starts and commits a detection transaction',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });

        await service.detectKnowledgeGaps(validContext);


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
// 5. GAP PERSISTENCE
// ============================================================

test(

    'persists detected knowledge gaps',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });

        await service.detectKnowledgeGaps(validContext);


        assert.ok(

            db.calls.some(call =>

                call.sql.includes(
                    'INSERT INTO public.ticket_knowledge_gaps'
                )

            )

        );

    }

);


// ============================================================
// 6. ROLLBACK
// ============================================================

test(

    'rolls back when knowledge gap detection fails',

    async () => {

        const calls = [];

        const client = {

            query: async (sql) => {

                calls.push(sql);

                if (
                    sql.includes('WITH cluster_signals')
                ) {

                    throw new Error(
                        'Knowledge analysis failed.'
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
            createKnowledgeGapDetectionService({ db });


        await assert.rejects(

            () => service.detectKnowledgeGaps(validContext),

            /Knowledge analysis failed/

        );


        assert.ok(calls.includes('BEGIN'));

        assert.ok(calls.includes('ROLLBACK'));

    }

);


// ============================================================
// 7. GAP LIST RETRIEVAL
// ============================================================

test(

    'retrieves knowledge gaps with pagination',

    async () => {

        const db = createMockDatabase();

        db.query = async (sql) => {

            if (sql.includes('COUNT(*)')) {

                return {

                    rows: [
                        {
                            total: 10
                        }
                    ]

                };

            }

            return {

                rows: [

                    {

                        id: GAP_ID,

                        cluster_id: CLUSTER_ID,

                        gap_type: 'no_knowledge_match',

                        severity: 'high'

                    }

                ]

            };

        };


        const service =
            createKnowledgeGapDetectionService({ db });


        const result = await service.getKnowledgeGaps({

            ...validContext,

            page: 1,

            limit: 5

        });


        assert.equal(result.gaps.length, 1);

        assert.equal(
            result.pagination.total,
            10
        );

        assert.equal(
            result.pagination.totalPages,
            2
        );

    }

);


// ============================================================
// 8. STATUS FILTER VALIDATION
// ============================================================

test(

    'rejects invalid knowledge gap statuses',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });


        await assert.rejects(

            () => service.getKnowledgeGaps({

                ...validContext,

                status: 'invalid'

            }),

            {
                statusCode: 400
            }

        );

    }

);


// ============================================================
// 9. SEVERITY FILTER VALIDATION
// ============================================================

test(

    'rejects invalid severity filters',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });


        await assert.rejects(

            () => service.getKnowledgeGaps({

                ...validContext,

                severity: 'extreme'

            }),

            {
                statusCode: 400
            }

        );

    }

);


// ============================================================
// 10. ADMIN AUTHORIZATION
// ============================================================

test(

    'allows organization administrators to detect gaps',

    async () => {

        const db = createMockDatabase();

        const service =
            createKnowledgeGapDetectionService({ db });


        const result = await service.detectKnowledgeGaps({

            organizationId: ORGANIZATION_ID,

            role: 'admin'

        });


        assert.equal(result.success, true);

    }

);