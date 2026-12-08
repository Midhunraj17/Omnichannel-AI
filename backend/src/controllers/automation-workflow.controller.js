import {

    executeAutomationWorkflow,

    getAutomationWorkflowHistory

} from '../services/automation-workflow.service.js';


// ============================================================
// AUTOMATION WORKFLOW CONTROLLER
// ============================================================

export const createAutomationWorkflowController = ({

    executeFn = executeAutomationWorkflow,

    historyFn = getAutomationWorkflowHistory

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

        try {

            const result = await executeFn({

                ...context(req),

                ticketId: req.body.ticketId,

                triggerEvent: req.body.triggerEvent,

                eventKey: req.body.eventKey,

                context: req.body.context ?? {}

            });


            return res.status(200).json({

                success: result.success,

                message:
                    'Automation workflow evaluation completed.',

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