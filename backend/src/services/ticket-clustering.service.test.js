import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createTicketClusteringService
} from './ticket-clustering.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const CLUSTER_ID =
    '22222222-2222-4222-8222-222222222222';


const createMockDatabase = () => {

    const calls = [];

    const client = {

        query: async (sql, values = []) => {

            calls.push({
                sql,
                values
            });


            if (
                sql.includes('WITH ticket_tokens')
            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            normalized_category: 'payment',

                            normalized_subcategory: 'checkout',

                            normalized_pattern:
                                'checkout failed payment',

                            ticket_count: 2,

                            open_ticket_count: 1,

                            resolved_ticket_count: 1,

                            average_confidence: 0.95,

                            representative_ticket_id:
                                '33333333-3333-4333-8333-333333333333',

                            ticket_ids: [

                                '33333333-3333-4333-8333-333333333333',

                                '44444444-4444-4444-8444-444444444444'

                            ],

                            cluster_label:
                                'Payment failed during checkout'

                        }

                    ]

                };

            }


            if (
                sql.includes('INSERT INTO public.ticket_clusters')
            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {
                            id: CLUSTER_ID
                        }

                    ]

                };

            }


            if (
                sql.includes('INSERT INTO public.ticket_cluster_members')
            ) {

                return {

                    rowCount: 1,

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

        query: client.query

    };

};


const validContext = {

    organizationId: ORGANIZATION_ID,

    role: 'owner'

};


// ============================================================
// 1. VALID CLUSTER REBUILD
// ============================================================

test(

    'rebuilds ticket clusters successfully',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketClusteringService({ db });

        const result = await service.rebuildClusters(
            validContext
        );

        assert.equal(result.success, true);

        assert.equal(
            result.clustersCreatedOrUpdated,
            1
        );

        assert.equal(
            result.totalClusteredTickets,
            2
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
            createTicketClusteringService({ db });

        await assert.rejects(

            () => service.rebuildClusters({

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

    'rejects unauthorized clustering operations',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketClusteringService({ db });

        await assert.rejects(

            () => service.rebuildClusters({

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
// 4. TRANSACTION VALIDATION
// ============================================================

test(

    'starts and commits a transaction during rebuilding',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketClusteringService({ db });

        await service.rebuildClusters(validContext);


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
// 5. CLUSTER MEMBERSHIP
// ============================================================

test(

    'inserts tickets into their generated clusters',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketClusteringService({ db });

        await service.rebuildClusters(validContext);


        assert.equal(

            db.calls.filter(call =>

                call.sql.includes(
                    'INSERT INTO public.ticket_cluster_members'
                )

            ).length,

            2

        );

    }

);


// ============================================================
// 6. CLUSTER RETRIEVAL
// ============================================================

test(

    'retrieves clusters with pagination',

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
                        id: CLUSTER_ID,
                        ticket_count: 5
                    }
                ]

            };

        };


        const service =
            createTicketClusteringService({ db });

        const result = await service.getClusters({

            ...validContext,

            page: 1,

            limit: 5

        });


        assert.equal(
            result.clusters.length,
            1
        );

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
// 7. CLUSTER TICKET RETRIEVAL
// ============================================================

test(

    'retrieves tickets belonging to a cluster',

    async () => {

        const db = createMockDatabase();

        db.query = async () => ({

            rowCount: 1,

            rows: [

                {
                    id: '33333333-3333-4333-8333-333333333333',
                    title: 'Payment failed'
                }

            ]

        });


        const service =
            createTicketClusteringService({ db });

        const result = await service.getClusterTickets({

            ...validContext,

            clusterId: CLUSTER_ID

        });


        assert.equal(
            result.total,
            1
        );

        assert.equal(
            result.tickets[0].title,
            'Payment failed'
        );

    }

);


// ============================================================
// 8. INVALID CLUSTER ID
// ============================================================

test(

    'rejects invalid cluster IDs',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketClusteringService({ db });

        await assert.rejects(

            () => service.getClusterTickets({

                ...validContext,

                clusterId: 'invalid'

            }),

            {
                statusCode: 400
            }

        );

    }

);


// ============================================================
// 9. ROLLBACK ON FAILURE
// ============================================================

test(

    'rolls back clustering transactions when rebuilding fails',

    async () => {

        const calls = [];

        const client = {

            query: async (sql) => {

                calls.push(sql);

                if (
                    sql.includes('WITH ticket_tokens')
                ) {

                    throw new Error(
                        'Clustering database failure.'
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
            createTicketClusteringService({ db });


        await assert.rejects(

            () => service.rebuildClusters(validContext),

            /Clustering database failure/

        );


        assert.ok(
            calls.includes('BEGIN')
        );

        assert.ok(
            calls.includes('ROLLBACK')
        );

    }

);