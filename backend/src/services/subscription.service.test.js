import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createSubscriptionService
} from './subscription.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const MEMBER_ID =
    '22222222-2222-4222-8222-222222222222';

const FREE_PLAN_ID =
    '33333333-3333-4333-8333-333333333333';

const PAID_PLAN_ID =
    '44444444-4444-4444-8444-444444444444';


const createMockDatabase = ({
    queryHandler,
    clientHandler
}) => {

    const queries = [];

    const client = {

        async query(sql, params = []) {

            queries.push({
                sql,
                params
            });

            if (clientHandler) {

                return clientHandler(
                    sql,
                    params
                );

            }

            return {
                rows: []
            };

        },

        release() {}

    };


    return {

        queries,

        async query(sql, params = []) {

            queries.push({
                sql,
                params
            });

            return queryHandler
                ? queryHandler(sql, params)
                : { rows: [] };

        },

        async connect() {

            return client;

        }

    };

};


// ============================================================
// PLAN RETRIEVAL
// ============================================================

test(
    'returns available subscription plans',
    async () => {

        const database = createMockDatabase({

            queryHandler: async () => ({

                rows: [

                    {
                        id: FREE_PLAN_ID,
                        code: 'free',
                        name: 'Free'
                    },

                    {
                        id: PAID_PLAN_ID,
                        code: 'starter',
                        name: 'Starter'
                    }

                ]

            })

        });


        const service =
            createSubscriptionService(database);


        const plans =
            await service.getAvailablePlans();


        assert.equal(plans.length, 2);

        assert.equal(plans[0].code, 'free');

        assert.equal(plans[1].code, 'starter');

    }

);


// ============================================================
// CURRENT SUBSCRIPTION
// ============================================================

test(
    'returns current organization subscription',
    async () => {

        const database = createMockDatabase({

            queryHandler: async () => ({

                rows: [

                    {

                        subscription_id: 'subscription-1',

                        organization_id: ORGANIZATION_ID,

                        plan_code: 'free',

                        status: 'active'

                    }

                ]

            })

        });


        const service =
            createSubscriptionService(database);


        const subscription =
            await service.getCurrentSubscription(
                ORGANIZATION_ID
            );


        assert.equal(
            subscription.organization_id,
            ORGANIZATION_ID
        );

        assert.equal(
            subscription.plan_code,
            'free'
        );

    }

);


// ============================================================
// SUBSCRIPTION HISTORY
// ============================================================

test(
    'returns organization subscription history',
    async () => {

        const database = createMockDatabase({

            queryHandler: async () => ({

                rows: [

                    {
                        id: 'subscription-1',
                        plan_code: 'free',
                        status: 'superseded'
                    },

                    {
                        id: 'subscription-2',
                        plan_code: 'free',
                        status: 'active'
                    }

                ]

            })

        });


        const service =
            createSubscriptionService(database);


        const history =
            await service.getSubscriptionHistory(
                ORGANIZATION_ID
            );


        assert.equal(history.length, 2);

        assert.equal(
            history[0].status,
            'superseded'
        );

    }

);


// ============================================================
// SUBSCRIPTION VALIDATION
// ============================================================

test(
    'rejects missing organization context',
    async () => {

        const database = createMockDatabase({});

        const service =
            createSubscriptionService(database);


        await assert.rejects(

            service.changeSubscription({

                organizationId: null,

                memberId: MEMBER_ID,

                planCode: 'free'

            }),

            {
                statusCode: 400
            }

        );

    }

);


test(
    'rejects invalid subscription plan code',
    async () => {

        const database = createMockDatabase({});

        const service =
            createSubscriptionService(database);


        await assert.rejects(

            service.changeSubscription({

                organizationId: ORGANIZATION_ID,

                memberId: MEMBER_ID,

                planCode: 'INVALID PLAN'

            }),

            {
                statusCode: 400
            }

        );

    }

);


// ============================================================
// SUBSCRIPTION TRANSACTIONS
// ============================================================

test(
    'creates a free subscription successfully',
    async () => {

        const database = createMockDatabase({

            clientHandler: async (sql, params) => {

                if (sql.includes('SELECT id')) {

                    return {

                        rows: [
                            {
                                id: ORGANIZATION_ID
                            }
                        ]

                    };

                }


                if (sql.includes('FROM public.subscription_plans')) {

                    return {

                        rows: [

                            {

                                id: FREE_PLAN_ID,

                                code: 'free',

                                monthly_price_minor: 0

                            }

                        ]

                    };

                }


                if (
                    sql.includes(
                        'FROM public.organization_subscriptions'
                    )
                ) {

                    return {
                        rows: []
                    };

                }


                if (
                    sql.includes(
                        'INSERT INTO public.organization_subscriptions'
                    )
                ) {

                    return {

                        rows: [

                            {

                                id: 'subscription-new',

                                organization_id: ORGANIZATION_ID,

                                plan_id: FREE_PLAN_ID,

                                status: 'active'

                            }

                        ]

                    };

                }


                return {
                    rows: []
                };

            }

        });


        const service =
            createSubscriptionService(database);


        const result =
            await service.changeSubscription({

                organizationId: ORGANIZATION_ID,

                memberId: MEMBER_ID,

                planCode: 'free'

            });


        assert.equal(result.changed, true);

        assert.equal(
            result.subscription.status,
            'active'
        );


        assert.ok(

            database.queries.some(

                q => q.sql.includes('COMMIT')

            )

        );

    }

);


test(
    'rejects paid plan activation before billing integration',
    async () => {

        const database = createMockDatabase({

            clientHandler: async (sql) => {

                if (sql.includes('SELECT id')) {

                    return {

                        rows: [
                            {
                                id: ORGANIZATION_ID
                            }
                        ]

                    };

                }


                if (sql.includes('FROM public.subscription_plans')) {

                    return {

                        rows: [

                            {

                                id: PAID_PLAN_ID,

                                code: 'starter',

                                monthly_price_minor: null

                            }

                        ]

                    };

                }


                if (
                    sql.includes(
                        'FROM public.organization_subscriptions'
                    )
                ) {

                    return {
                        rows: []
                    };

                }


                return {
                    rows: []
                };

            }

        });


        const service =
            createSubscriptionService(database);


        await assert.rejects(

            service.changeSubscription({

                organizationId: ORGANIZATION_ID,

                memberId: MEMBER_ID,

                planCode: 'starter'

            }),

            {

                statusCode: 409

            }

        );


        assert.ok(

            database.queries.some(

                q => q.sql.includes('ROLLBACK')

            )

        );

    }

);