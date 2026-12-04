import express from 'express';

import {
    ticketRoutingController
} from '../controllers/ticket-routing.controller.js';

import {
    ticketIntakeController
} from '../controllers/ticket-intake.controller.js';

import {
    ticketEscalationController
} from '../controllers/ticket-escalation.controller.js';

import {
    ticketPipelineController
} from '../controllers/ticket-pipeline.controller.js';

import {
    ticketLifecycleController
} from '../controllers/ticket-lifecycle.controller.js';

import {
    authenticateUser
} from '../middleware/auth.middleware.js';

import {
    requireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';


export const createTicketRouter = ({

    authenticateUserMiddleware = authenticateUser,

    requireOrganizationMiddleware = requireOrganization,

    ticketRoutingControllerFn = ticketRoutingController,

    ticketIntakeControllerFn = ticketIntakeController,

    ticketEscalationControllerFn = ticketEscalationController,

    ticketPipelineControllerFn = ticketPipelineController,

    ticketLifecycleControllerFn = ticketLifecycleController

} = {}) => {

    const router = express.Router();

    // =================================================
    // COMMON AUTHORIZATION
    // =================================================

    router.use(
        authenticateUserMiddleware,
        requireOrganizationMiddleware,
        requireRoles(
            'owner',
            'admin',
            'support_agent'
        )
    );

    // =================================================
    // TICKET LISTING
    // =================================================

    router.get(
        '/',
        ticketLifecycleControllerFn.list
    );

    // =================================================
    // AI TICKET PIPELINE
    // =================================================

    router.post(
        '/pipeline/from-conversation',
        ticketPipelineControllerFn
    );

    // =================================================
    // TICKET INTAKE
    // =================================================

    router.post(
        '/from-conversation',
        ticketIntakeControllerFn
    );

    // =================================================
    // TICKET DETAILS
    // =================================================

    router.get(
        '/:ticketId',
        ticketLifecycleControllerFn.details
    );

    // =================================================
    // TICKET STATUS
    // =================================================

    router.patch(
        '/:ticketId/status',
        ticketLifecycleControllerFn.updateStatus
    );

    // =================================================
    // TICKET COMMENTS
    // =================================================

    router.get(
        '/:ticketId/comments',
        ticketLifecycleControllerFn.comments
    );

    router.post(
        '/:ticketId/comments',
        ticketLifecycleControllerFn.addComment
    );

    // =================================================
    // AUTOMATIC ASSIGNMENT
    // =================================================

    router.post(
        '/:ticketId/auto-assign',

        requireRoles('owner', 'admin'),

        ticketRoutingControllerFn
    );

    // =================================================
    // ESCALATION
    // =================================================

    router.post(
        '/:ticketId/escalation/evaluate',

        requireRoles('owner', 'admin'),

        ticketEscalationControllerFn
    );

    return router;
};


export default createTicketRouter();