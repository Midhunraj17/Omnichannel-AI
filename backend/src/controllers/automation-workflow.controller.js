import {
    executeAutomationWorkflow,
    getAutomationWorkflowHistory
} from '../services/automation-workflow.service.js';

import {
    authorizeAutomationExecution,
    recordAutomationGovernanceAudit
} from '../services/automation-governance.service.js';

export const createAutomationWorkflowController = ({
    executeFn = executeAutomationWorkflow,
    historyFn = getAutomationWorkflowHistory,
    authorizeFn = authorizeAutomationExecution,
    auditFn = recordAutomationGovernanceAudit
} = {}) => {

    const context = req => ({
        organizationId: req.organization.id,
        memberId: req.organization.memberId,
        role: req.organization.role
    });

    // ========================================================
    // EXECUTE WORKFLOW
    // ========================================================

    const execute = async (req, res, next) => {
        const authContext = context(req);

        const auditContext = {
            ...authContext,
            ticketId: req.body.ticketId,
            triggerEvent: req.body.triggerEvent,
            eventKey: req.body.eventKey,
            ipAddress: req.ip,
            userAgent: req.get('user-agent')
        };

        try {
            await authorizeFn(auditContext);

            const result = await executeFn({
                ...authContext,
                ticketId: req.body.ticketId,
                triggerEvent: req.body.triggerEvent,
                eventKey: req.body.eventKey,
                context: req.body.context ?? {}
            });

            await auditFn({
                ...authContext,
                ticketId: req.body.ticketId,
                eventKey: result.eventKey ?? req.body.eventKey,
                triggerEvent: req.body.triggerEvent,
                eventType: result.success
                    ? 'execution_completed'
                    : 'execution_failed',
                executionStatus: result.success
                    ? 'completed'
                    : 'failed',
                details: {
                    evaluatedCount: result.evaluatedCount,
                    matchedCount: result.matchedCount,
                    executions: result.executions?.map(item => ({
                        ruleId: item.ruleId,
                        status: item.status
                    })) ?? []
                },
                ipAddress: req.ip,
                userAgent: req.get('user-agent')
            });

            return res.status(200).json({
                success: result.success,
                message: 'Automation workflow evaluation completed.',
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    // ========================================================
    // EXECUTION HISTORY
    // ========================================================

    const history = async (req, res, next) => {
        try {
            const result = await historyFn({
                ...context(req),
                ticketId: req.query.ticketId,
                page: req.query.page,
                limit: req.query.limit
            });

            return res.status(200).json({
                success: true,
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    return {
        execute,
        history
    };
};

export const automationWorkflowController =
    createAutomationWorkflowController();