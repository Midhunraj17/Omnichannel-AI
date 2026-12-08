import express from 'express';

import {
    ticketRoutingController
} from '../controllers/ticket-routing.controller.js';

import {
    ticketDashboardController
} from '../controllers/ticket-dashboard.controller.js';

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
    ticketConversationController
} from '../controllers/ticket-conversation.controller.js';

import {
    ticketNotificationController
} from '../controllers/ticket-notification.controller.js';

import {
    authenticateUser
} from '../middleware/auth.middleware.js';

import {
    requireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';


// =====================================================
// ROUTER FACTORY
// =====================================================

export const createTicketRouter = ({

    authenticateUserMiddleware = authenticateUser,

    requireOrganizationMiddleware = requireOrganization,

    ticketRoutingControllerFn = ticketRoutingController,

    ticketIntakeControllerFn = ticketIntakeController,

    ticketEscalationControllerFn = ticketEscalationController,

    ticketPipelineControllerFn = ticketPipelineController,

    ticketLifecycleControllerFn = ticketLifecycleController,

    ticketConversationControllerFn = ticketConversationController,

    ticketDashboardControllerFn = ticketDashboardController,

    ticketNotificationControllerFn =
        ticketNotificationController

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
    // NOTIFICATIONS
    // Keep these before /:ticketId routes.
    // =================================================

    router.get(

        '/notifications',

        ticketNotificationControllerFn.list

    );


    router.get(

        '/notifications/unread-count',

        ticketNotificationControllerFn.unreadCount

    );


    router.patch(

        '/notifications/read-all',

        ticketNotificationControllerFn.markAllAsRead

    );


    router.patch(

        '/notifications/:notificationId/read',

        ticketNotificationControllerFn.markAsRead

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
    // TICKETS LINKED TO A CONVERSATION
    // =================================================

    router.get(

        '/conversation/:conversationId',

        ticketConversationControllerFn.ticketsByConversation

    );


    // =================================================
    // TICKET INTAKE
    // =================================================

    router.post(

        '/from-conversation',

        ticketIntakeControllerFn

    );


    // =================================================
    // CONVERSATION LINKED TO A TICKET
    // =================================================

    router.get(

        '/:ticketId/conversation',

        ticketConversationControllerFn.conversationByTicket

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


    // =================================================
    // AGENT AND ORGANIZATION DASHBOARD
    // =================================================

    router.get(

        '/dashboard/queue',

        ticketDashboardControllerFn.queue

    );


    router.get(

        '/dashboard/workload',

        ticketDashboardControllerFn.workload

    );


    router.get(

        '/dashboard/overview',

        requireRoles('owner', 'admin'),

        ticketDashboardControllerFn.overview

    );


    return router;

};


export default createTicketRouter();