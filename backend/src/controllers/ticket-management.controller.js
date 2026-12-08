import {
    assignTicket,
    listAssignableAgents,
    updateTicketPriority,
    getTicketManagementHistory
} from '../services/ticket-management.service.js';

export const createTicketManagementController = ({
    assignTicketFn = assignTicket,
    listAssignableAgentsFn = listAssignableAgents,
    updateTicketPriorityFn = updateTicketPriority,
    getTicketManagementHistoryFn = getTicketManagementHistory
} = {}) => {

    const context = (req) => ({
        organizationId: req.organization.id,
        memberId: req.organization.memberId,
        role: req.organization.role
    });

    const agents = async (req, res, next) => {
        try {
            const result = await listAssignableAgentsFn(
                context(req)
            );

            return res.status(200).json({
                success: true,
                data: {
                    agents: result
                }
            });

        } catch (error) {
            return next(error);
        }
    };

    const assign = async (req, res, next) => {
        try {
            const result = await assignTicketFn({
                ...context(req),
                ticketId: req.params.ticketId,
                agentId: req.body?.agentId ?? null,
                reason: req.body?.reason ?? null
            });

            return res.status(200).json({
                success: true,
                message: 'Ticket assignment updated successfully.',
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    const priority = async (req, res, next) => {
        try {
            const result = await updateTicketPriorityFn({
                ...context(req),
                ticketId: req.params.ticketId,
                priority: req.body?.priority,
                reason: req.body?.reason ?? null
            });

            return res.status(200).json({
                success: true,
                message: 'Ticket priority updated successfully.',
                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    const history = async (req, res, next) => {
        try {
            const result = await getTicketManagementHistoryFn({
                ...context(req),
                ticketId: req.params.ticketId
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
        agents,
        assign,
        priority,
        history
    };
};

export const ticketManagementController =
    createTicketManagementController();