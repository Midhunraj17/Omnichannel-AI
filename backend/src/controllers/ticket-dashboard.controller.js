import {
    getAgentQueue,
    getAgentWorkload,
    getOrganizationDashboard
} from '../services/ticket-dashboard.service.js';

export const createTicketDashboardController = ({
    getAgentQueueFn = getAgentQueue,
    getAgentWorkloadFn = getAgentWorkload,
    getOrganizationDashboardFn = getOrganizationDashboard
} = {}) => {

    const getContext = (req) => ({
        organizationId: req.organization?.id,
        memberId: req.organization?.memberId,
        role: req.organization?.role
    });

    const queue = async (req, res, next) => {
        try {
            const result = await getAgentQueueFn({
                ...getContext(req),

                status: req.query.status,
                priority: req.query.priority,
                search: req.query.search,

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

    const workload = async (req, res, next) => {
        try {
            const result = await getAgentWorkloadFn({
                ...getContext(req),
                targetMemberId: req.query.member_id
            });

            return res.status(200).json({
                success: true,
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    const overview = async (req, res, next) => {
        try {
            const result = await getOrganizationDashboardFn(
                getContext(req)
            );

            return res.status(200).json({
                success: true,
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    return {
        queue,
        workload,
        overview
    };
};

export const ticketDashboardController =
    createTicketDashboardController();