import {

    createAutomationRule,

    getAutomationRules,

    getAutomationRule,

    updateAutomationRule,

    setAutomationRuleEnabled,

    deleteAutomationRule,

    previewAutomationRules

} from '../services/automation-rules.service.js';


// ============================================================
// AUTOMATION RULES CONTROLLER
// ============================================================

export const createAutomationRulesController = ({

    createFn = createAutomationRule,

    listFn = getAutomationRules,

    getFn = getAutomationRule,

    updateFn = updateAutomationRule,

    enabledFn = setAutomationRuleEnabled,

    deleteFn = deleteAutomationRule,

    previewFn = previewAutomationRules

} = {}) => {


    const context = req => ({

        organizationId: req.organization.id,

        role: req.organization.role,

        memberId: req.organization.memberId

    });


    // ========================================================
    // CREATE RULE
    // ========================================================

    const create = async (req, res, next) => {

        try {

            const result = await createFn({

                ...context(req),

                ...req.body

            });


            return res.status(201).json({

                success: true,

                message: 'Automation rule created successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // LIST RULES
    // ========================================================

    const list = async (req, res, next) => {

        try {

            const enabled = req.query.enabled === undefined

                ? undefined

                : req.query.enabled === 'true'

                    ? true

                    : req.query.enabled === 'false'

                        ? false

                        : null;


            if (enabled === null) {

                return res.status(400).json({

                    success: false,

                    message: 'enabled must be true or false.'

                });

            }


            const result = await listFn({

                ...context(req),

                page: req.query.page,

                limit: req.query.limit,

                triggerEvent: req.query.triggerEvent,

                enabled

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // GET SINGLE RULE
    // ========================================================

    const get = async (req, res, next) => {

        try {

            const result = await getFn({

                ...context(req),

                ruleId: req.params.ruleId

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // UPDATE RULE
    // ========================================================

    const update = async (req, res, next) => {

        try {

            const result = await updateFn({

                ...context(req),

                ruleId: req.params.ruleId,

                updates: req.body

            });


            return res.status(200).json({

                success: true,

                message: 'Automation rule updated successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // ENABLE / DISABLE
    // ========================================================

    const setEnabled = async (req, res, next) => {

        try {

            const result = await enabledFn({

                ...context(req),

                ruleId: req.params.ruleId,

                enabled: req.body.enabled

            });


            return res.status(200).json({

                success: true,

                message: req.body.enabled

                    ? 'Automation rule enabled successfully.'

                    : 'Automation rule disabled successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // DELETE RULE
    // ========================================================

    const remove = async (req, res, next) => {

        try {

            const result = await deleteFn({

                ...context(req),

                ruleId: req.params.ruleId

            });


            return res.status(200).json({

                success: true,

                message: 'Automation rule deleted successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // PREVIEW RULE MATCHING
    // ========================================================

    const preview = async (req, res, next) => {

        try {

            const result = await previewFn({

                ...context(req),

                triggerEvent: req.body.triggerEvent,

                context: req.body.context

            });


            return res.status(200).json({

                success: true,

                message: 'Automation rule evaluation completed.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    return {

        create,

        list,

        get,

        update,

        setEnabled,

        remove,

        preview

    };

};


export const automationRulesController =
    createAutomationRulesController();