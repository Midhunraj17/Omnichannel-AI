import express from 'express';


import {
    authenticateUser
} from '../middleware/auth.middleware.js';


import {
    requireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';


import {
    subscriptionService
} from '../services/subscription.service.js';


const router = express.Router();


router.use(authenticateUser);


// ============================================================
// GET AVAILABLE SUBSCRIPTION PLANS
// ============================================================

router.get(

    '/plans',

    async (req, res, next) => {

        try {

            const plans =
                await subscriptionService.getAvailablePlans();


            return res.status(200).json({

                success: true,

                data: {

                    plans,

                    total: plans.length

                }

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// GET CURRENT ORGANIZATION SUBSCRIPTION
// ============================================================

router.get(

    '/current',

    requireOrganization,

    async (req, res, next) => {

        try {

            const subscription =
                await subscriptionService.getCurrentSubscription(

                    req.organization.id

                );


            if (!subscription) {

                return res.status(404).json({

                    success: false,

                    message: 'No active subscription found'

                });

            }


            return res.status(200).json({

                success: true,

                data: {

                    subscription

                }

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// CHANGE SUBSCRIPTION
// ============================================================

router.post(

    '/current/change',

    requireOrganization,

    requireRoles('owner', 'admin'),

    async (req, res, next) => {

        try {

            const result =
                await subscriptionService.changeSubscription({

                    organizationId: req.organization.id,

                    memberId: req.organization.memberId,

                    planCode: req.body.planCode

                });


            return res.status(200).json({

                success: true,

                message: result.message,

                data: result

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// GET SUBSCRIPTION HISTORY
// ============================================================

router.get(

    '/history',

    requireOrganization,

    requireRoles('owner', 'admin'),

    async (req, res, next) => {

        try {

            const history =
                await subscriptionService.getSubscriptionHistory(

                    req.organization.id

                );


            return res.status(200).json({

                success: true,

                data: {

                    history,

                    total: history.length

                }

            });


        } catch (error) {

            next(error);

        }

    }

);


export default router;