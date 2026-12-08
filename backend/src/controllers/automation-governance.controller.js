import {
    getAutomationGovernancePolicy,
    updateAutomationGovernancePolicy,
    getAutomationGovernanceAuditHistory
} from '../services/automation-governance.service.js';

export const createAutomationGovernanceController = ({
    getPolicyFn = getAutomationGovernancePolicy,
    updatePolicyFn = updateAutomationGovernancePolicy,
    auditHistoryFn = getAutomationGovernanceAuditHistory
} = {}) => {

    const context = req => ({
        organizationId: req.organization.id,
        memberId: req.organization.memberId,
        role: req.organization.role
    });

    // ========================================================
    // GET POLICY
    // ========================================================

    const getPolicy = async (req, res, next) => {
        try {
            const result = await getPolicyFn(context(req));

            return res.status(200).json({
                success: true,
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    // ========================================================
    // UPDATE POLICY
    // ========================================================

    const updatePolicy = async (req, res, next) => {
        try {
            const result = await updatePolicyFn({
                ...context(req),
                ...req.body
            });

            return res.status(200).json({
                success: true,
                message: 'Automation governance policy updated.',
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    // ========================================================
    // AUDIT HISTORY
    // ========================================================

    const auditHistory = async (req, res, next) => {
        try {
            const result = await auditHistoryFn({
                ...context(req),
                eventType: req.query.eventType,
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
        getPolicy,
        updatePolicy,
        auditHistory
    };
};

export const automationGovernanceController =
    createAutomationGovernanceController();