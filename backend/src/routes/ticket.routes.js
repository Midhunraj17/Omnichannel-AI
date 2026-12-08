import express from 'express';

import {
    ticketRoutingController
} from '../controllers/ticket-routing.controller.js';

import {
    ticketDashboardController
} from '../controllers/ticket-dashboard.controller.js';

import {
    automationGovernanceController
} from '../controllers/automation-governance.controller.js';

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
    ticketFeedbackController
} from '../controllers/ticket-feedback.controller.js';

import {
    ticketClusteringController
} from '../controllers/ticket-clustering.controller.js';

import {
    ticketResolutionSuggestionController
} from '../controllers/ticket-resolution-suggestion.controller.js';

import {
    knowledgeGapDetectionController
} from '../controllers/knowledge-gap-detection.controller.js';

import {
    feedbackLearningController
} from '../controllers/feedback-learning.controller.js';

import {
    resolutionIntelligenceController
} from '../controllers/resolution-intelligence.controller.js';

import {
    automationRulesController
} from '../controllers/automation-rules.controller.js';

import {
    authenticateUser
} from '../middleware/auth.middleware.js';

import {
    requireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';

import {
    automationWorkflowController
} from '../controllers/automation-workflow.controller.js';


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

    ticketManagementControllerFn = ticketManagementController,

    ticketFeedbackControllerFn = ticketFeedbackController,

    ticketClusteringControllerFn = ticketClusteringController,

    ticketResolutionSuggestionControllerFn =
        ticketResolutionSuggestionController,

    knowledgeGapDetectionControllerFn =
        knowledgeGapDetectionController,

    feedbackLearningControllerFn =
        feedbackLearningController,

    resolutionIntelligenceControllerFn =
        resolutionIntelligenceController,

    automationRulesControllerFn =
        automationRulesController,

    automationWorkflowControllerFn =
    automationWorkflowController,

    automationGovernanceControllerFn =
    automationGovernanceController,

} = {}) => {

    const router = express.Router();


    // ========================================================
    // AUTHENTICATION & ORGANIZATION AUTHORIZATION
    // ========================================================

    router.use(

        authenticateUserMiddleware,

        requireOrganizationMiddleware,

        requireRoles(

            'owner',

            'admin',

            'support_agent'

        )

    );


    // ========================================================
    // NOTIFICATIONS
    // ========================================================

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


    // ========================================================
    // TICKET LISTING
    // ========================================================

    router.get(
        '/',
        ticketLifecycleControllerFn.list
    );


    // ========================================================
    // MANAGEMENT
    // ========================================================

    router.get(

        '/management/agents',

        requireRoles('owner', 'admin'),

        ticketManagementControllerFn.agents

    );


    // ========================================================
    // AI PIPELINE
    // ========================================================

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


    // ========================================================
    // PHASE 9.7: AUTOMATION RULES ENGINE
    // ========================================================

    router.post(

        '/automation-rules',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.create

    );


    router.get(

        '/automation-rules',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.list

    );


    router.post(

        '/automation-rules/preview',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.preview

    );


    router.get(

        '/automation-rules/:ruleId',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.get

    );


    router.patch(

        '/automation-rules/:ruleId',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.update

    );


    router.patch(

        '/automation-rules/:ruleId/enabled',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.setEnabled

    );


    router.delete(

        '/automation-rules/:ruleId',

        requireRoles('owner', 'admin'),

        automationRulesControllerFn.remove

    );

    // ========================================================
// PHASE 9.8: AUTOMATED WORKFLOW EXECUTION
// ========================================================

router.post(

    '/automation-workflows/execute',

    requireRoles('owner', 'admin'),

    automationWorkflowControllerFn.execute

);


router.get(

    '/automation-workflows/history',

    requireRoles('owner', 'admin'),

    automationWorkflowControllerFn.history

);

    // ========================================================
    // PHASE 9.9: AUTOMATION GOVERNANCE & SECURITY
    // ========================================================

    router.get(
        '/automation-governance/policy',
        requireRoles('owner', 'admin'),
        automationGovernanceControllerFn.getPolicy
    );

    router.patch(
        '/automation-governance/policy',
        requireRoles('owner', 'admin'),
        automationGovernanceControllerFn.updatePolicy
    );

    router.get(
        '/automation-governance/audit',
        requireRoles('owner', 'admin'),
        automationGovernanceControllerFn.auditHistory
    );


    // ========================================================
    // PHASE 9.6: RESOLUTION INTELLIGENCE ANALYTICS
    // ========================================================

    router.get(

        '/intelligence',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.overview

    );

    router.get(

        '/intelligence/performance',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.performance

    );

    router.get(

        '/intelligence/feedback',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.feedback

    );

    router.get(

        '/intelligence/suggestions',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.suggestions

    );

    router.get(

        '/intelligence/clusters',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.clusters

    );

    router.get(

        '/intelligence/knowledge-gaps',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.knowledgeGaps

    );

    router.get(

        '/intelligence/trends',

        requireRoles('owner', 'admin'),

        resolutionIntelligenceControllerFn.trends

    );


    // ========================================================
    // PHASE 9.5: FEEDBACK-BASED LEARNING ENGINE
    // ========================================================

    router.post(

        '/learning/rebuild',

        requireRoles('owner', 'admin'),

        feedbackLearningControllerFn.rebuild

    );

    router.get(

        '/learning/metrics',

        requireRoles('owner', 'admin'),

        feedbackLearningControllerFn.list

    );


    // ========================================================
    // PHASE 9.4: KNOWLEDGE GAP DETECTION
    // ========================================================

    router.post(

        '/knowledge-gaps/detect',

        requireRoles('owner', 'admin'),

        knowledgeGapDetectionControllerFn.detect

    );

    router.get(

        '/knowledge-gaps',

        requireRoles('owner', 'admin'),

        knowledgeGapDetectionControllerFn.list

    );


    // ========================================================
    // PHASE 9.2: INTELLIGENT TICKET CLUSTERING
    // ========================================================

    router.post(

        '/clusters/rebuild',

        requireRoles('owner', 'admin'),

        ticketClusteringControllerFn.rebuild

    );

    router.get(

        '/clusters',

        requireRoles('owner', 'admin'),

        ticketClusteringControllerFn.list

    );

    router.get(

        '/clusters/:clusterId/tickets',

        requireRoles('owner', 'admin'),

        ticketClusteringControllerFn.tickets

    );


    // ========================================================
    // PHASE 9.3: RESOLUTION SUGGESTIONS
    // ========================================================

    router.post(

        '/:ticketId/resolution-suggestions/generate',

        ticketResolutionSuggestionControllerFn.generate

    );

    router.get(

        '/:ticketId/resolution-suggestions',

        ticketResolutionSuggestionControllerFn.list

    );

    router.patch(

        '/:ticketId/resolution-suggestions/:suggestionId/decision',

        ticketResolutionSuggestionControllerFn.review

    );


    // ========================================================
    // PHASE 9.1: TICKET FEEDBACK
    // ========================================================

    router.post(
        '/:ticketId/feedback',
        ticketFeedbackControllerFn.submit
    );

    router.get(
        '/:ticketId/feedback',
        ticketFeedbackControllerFn.list
    );


    // ========================================================
    // TICKET MANAGEMENT HISTORY
    // ========================================================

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


    // ========================================================
    // CONVERSATION
    // ========================================================

    router.get(
        '/:ticketId/conversation',
        ticketConversationControllerFn.conversationByTicket
    );


    // ========================================================
    // TICKET DETAILS
    // ========================================================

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


    // ========================================================
    // AUTOMATIC ASSIGNMENT
    // ========================================================

    router.post(

        '/:ticketId/auto-assign',

        requireRoles('owner', 'admin'),

        ticketRoutingControllerFn

    );


    // ========================================================
    // ESCALATION
    // ========================================================

    router.post(

        '/:ticketId/escalation/evaluate',

        requireRoles('owner', 'admin'),

        ticketEscalationControllerFn

    );


    // ========================================================
    // DASHBOARD
    // ========================================================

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