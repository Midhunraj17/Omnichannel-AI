import { pool } from '../config/database.js';


const createError = (message, statusCode) => {

    const error = new Error(message);

    error.statusCode = statusCode;

    return error;

};


export const createSubscriptionService = (
    database = pool
) => {


    // ========================================================
    // GET AVAILABLE PLANS
    // ========================================================

    const getAvailablePlans = async () => {

        const result = await database.query(

            `
            SELECT

                id,

                code,

                name,

                description,

                monthly_price_minor,

                yearly_price_minor,

                currency,

                billing_interval,

                features,

                limits

            FROM public.subscription_plans

            WHERE is_active = TRUE

              AND is_public = TRUE

            ORDER BY

                CASE code

                    WHEN 'free' THEN 1

                    WHEN 'starter' THEN 2

                    WHEN 'growth' THEN 3

                    WHEN 'enterprise' THEN 4

                    ELSE 5

                END,

                name ASC;

            `

        );


        return result.rows;

    };


    // ========================================================
    // GET CURRENT SUBSCRIPTION
    // ========================================================

    const getCurrentSubscription = async (
        organizationId
    ) => {

        const result = await database.query(

            `
            SELECT

                s.id AS subscription_id,

                s.organization_id,

                s.status,

                s.billing_interval,

                s.current_period_start,

                s.current_period_end,

                s.trial_start,

                s.trial_end,

                s.cancel_at_period_end,

                s.cancelled_at,

                s.created_at,

                p.id AS plan_id,

                p.code AS plan_code,

                p.name AS plan_name,

                p.description AS plan_description,

                p.monthly_price_minor,

                p.yearly_price_minor,

                p.currency,

                p.features,

                p.limits

            FROM public.organization_subscriptions s

            INNER JOIN public.subscription_plans p

                ON p.id = s.plan_id

            WHERE s.organization_id = $1

              AND s.status IN (

                  'active',

                  'trialing',

                  'past_due'

              )

            ORDER BY s.created_at DESC

            LIMIT 1;

            `,

            [
                organizationId
            ]

        );


        return result.rows[0] || null;

    };


    // ========================================================
    // CHANGE SUBSCRIPTION PLAN
    // ========================================================

    const changeSubscription = async ({

        organizationId,

        memberId,

        planCode

    }) => {


        if (!organizationId || !memberId) {

            throw createError(
                'Organization and member context are required',
                400
            );

        }


        if (
            typeof planCode !== 'string' ||
            !/^[a-z0-9_-]+$/.test(planCode)
        ) {

            throw createError(
                'A valid subscription plan code is required',
                400
            );

        }


        const client = await database.connect();


        try {

            await client.query('BEGIN');


            // Lock organization to prevent concurrent plan changes.

            const organizationResult = await client.query(

                `
                SELECT id

                FROM public.organizations

                WHERE id = $1

                FOR UPDATE;

                `,

                [
                    organizationId
                ]

            );


            if (!organizationResult.rows.length) {

                throw createError(
                    'Organization not found',
                    404
                );

            }


            // Retrieve requested plan.

            const planResult = await client.query(

                `
                SELECT *

                FROM public.subscription_plans

                WHERE code = $1

                  AND is_active = TRUE

                  AND is_public = TRUE

                LIMIT 1;

                `,

                [
                    planCode
                ]

            );


            if (!planResult.rows.length) {

                throw createError(
                    'Subscription plan not found or unavailable',
                    404
                );

            }


            const requestedPlan = planResult.rows[0];


            // Retrieve existing subscription.

            const currentResult = await client.query(

                `
                SELECT *

                FROM public.organization_subscriptions

                WHERE organization_id = $1

                  AND status IN (

                      'active',

                      'trialing',

                      'past_due'

                  )

                LIMIT 1

                FOR UPDATE;

                `,

                [
                    organizationId
                ]

            );


            const currentSubscription =
                currentResult.rows[0] || null;


            // Prevent unnecessary subscription changes.

            if (
                currentSubscription &&
                currentSubscription.plan_id === requestedPlan.id &&
                currentSubscription.status === 'active'
            ) {

                await client.query('COMMIT');

                return {

                    changed: false,

                    message: 'Organization already uses this plan',

                    subscription: currentSubscription

                };

            }


            // Paid activation requires billing integration.

            if (
                requestedPlan.monthly_price_minor === null ||
                Number(requestedPlan.monthly_price_minor) > 0
            ) {

                throw createError(

                    'Paid plan activation requires billing integration. This feature will be available in Phase 10.4.',

                    409

                );

            }


            // Replace previous active subscription.

            if (currentSubscription) {

                await client.query(

                    `
                    UPDATE public.organization_subscriptions

                    SET

                        status = 'superseded',

                        updated_at = NOW()

                    WHERE id = $1;

                    `,

                    [
                        currentSubscription.id
                    ]

                );

            }


            // Create new subscription.

            const subscriptionResult = await client.query(

                `
                INSERT INTO public.organization_subscriptions (

                    organization_id,

                    plan_id,

                    status,

                    billing_interval,

                    created_by_member_id

                )

                VALUES (

                    $1,

                    $2,

                    'active',

                    'monthly',

                    $3

                )

                RETURNING *;

                `,

                [

                    organizationId,

                    requestedPlan.id,

                    memberId

                ]

            );


            const subscription = subscriptionResult.rows[0];


            // Record subscription event.

            await client.query(

                `
                INSERT INTO public.subscription_events (

                    organization_id,

                    subscription_id,

                    previous_plan_id,

                    new_plan_id,

                    changed_by_member_id,

                    event_type,

                    details

                )

                VALUES (

                    $1,

                    $2,

                    $3,

                    $4,

                    $5,

                    $6,

                    $7::JSONB

                );

                `,

                [

                    organizationId,

                    subscription.id,

                    currentSubscription?.plan_id || null,

                    requestedPlan.id,

                    memberId,

                    currentSubscription
                        ? 'plan_changed'
                        : 'subscription_created',

                    JSON.stringify({

                        previous_plan:
                            currentSubscription?.plan_id || null,

                        new_plan:
                            requestedPlan.code

                    })

                ]

            );


            await client.query('COMMIT');


            return {

                changed: true,

                message: 'Subscription updated successfully',

                subscription,

                plan: requestedPlan

            };


        } catch (error) {

            await client.query('ROLLBACK');

            throw error;

        } finally {

            client.release();

        }

    };


    // ========================================================
    // GET SUBSCRIPTION HISTORY
    // ========================================================

    const getSubscriptionHistory = async (
        organizationId
    ) => {

        const result = await database.query(

            `
            SELECT

                s.id,

                s.status,

                s.billing_interval,

                s.current_period_start,

                s.current_period_end,

                s.created_at,

                p.code AS plan_code,

                p.name AS plan_name

            FROM public.organization_subscriptions s

            INNER JOIN public.subscription_plans p

                ON p.id = s.plan_id

            WHERE s.organization_id = $1

            ORDER BY s.created_at DESC;

            `,

            [
                organizationId
            ]

        );


        return result.rows;

    };


    return {

        getAvailablePlans,

        getCurrentSubscription,

        changeSubscription,

        getSubscriptionHistory

    };

};


export const subscriptionService =
    createSubscriptionService();