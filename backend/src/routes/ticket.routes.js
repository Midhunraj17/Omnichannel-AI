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
    ticketManagementController
} from '../controllers/ticket-management.controller.js';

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
    ticketLifecycleControllerFn = ticketLifecycleController,
    ticketConversationControllerFn = ticketConversationController,
    ticketDashboardControllerFn = ticketDashboardController,
    ticketNotificationControllerFn = ticketNotificationController,
    ticketManagementControllerFn = ticketManagementController
} = {}) => {

    const router = express.Router();

    router.use(
        authenticateUserMiddleware,
        requireOrganizationMiddleware,
        requireRoles(
            'owner',
            'admin',
            'support_agent'
        )
    );

    // Notifications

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

    // Ticket listing

    router.get(
        '/',
        ticketLifecycleControllerFn.list
    );

    // Management: manager-only endpoints

    router.get(
        '/management/agents',
        requireRoles('owner', 'admin'),
        ticketManagementControllerFn.agents
    );

    // AI pipeline

    router.post(
        '/pipeline/from-conversation',
        ticketPipelineControllerFn
    );

    router.get(
        '/conversation/:conversationId',
        ticketConversationControllerFn.ticketsByConversation
    );

    router.post(
        '/from-conversation',
        ticketIntakeControllerFn
    );

    // Ticket-specific management

    router.get(
        '/:ticketId/management-history',
        ticketManagementControllerFn.history
    );

    router.patch(
        '/:ticketId/assignment',
        requireRoles('owner', 'admin'),
        ticketManagementControllerFn.assign
    );

    router.patch(
        '/:ticketId/priority',
        requireRoles('owner', 'admin'),
        ticketManagementControllerFn.priority
    );

    // Conversation

    router.get(
        '/:ticketId/conversation',
        ticketConversationControllerFn.conversationByTicket
    );

    // Ticket details

    router.get(
        '/:ticketId',
        ticketLifecycleControllerFn.details
    );

    router.patch(
        '/:ticketId/status',
        ticketLifecycleControllerFn.updateStatus
    );

    router.get(
        '/:ticketId/comments',
        ticketLifecycleControllerFn.comments
    );

    router.post(
        '/:ticketId/comments',
        ticketLifecycleControllerFn.addComment
    );

    // Automatic assignment

    router.post(
        '/:ticketId/auto-assign',
        requireRoles('owner', 'admin'),
        ticketRoutingControllerFn
    );

    // Escalation

    router.post(
        '/:ticketId/escalation/evaluate',
        requireRoles('owner', 'admin'),
        ticketEscalationControllerFn
    );

    // Dashboard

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