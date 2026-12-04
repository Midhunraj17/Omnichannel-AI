import {
    listTickets,
    getTicketDetails,
    updateTicketStatus,
    addTicketComment,
    getTicketComments
} from '../services/ticket-lifecycle.service.js';


export const createTicketLifecycleController = ({

    listTicketsFn = listTickets,

    getTicketDetailsFn = getTicketDetails,

    updateTicketStatusFn = updateTicketStatus,

    addTicketCommentFn = addTicketComment,

    getTicketCommentsFn = getTicketComments

} = {}) => {

    const getContext = (req) => ({
        organizationId: req.organization.id,
        memberId: req.organization.memberId,
        role: req.organization.role
    });

    // -----------------------------------------------
    // LIST TICKETS
    // -----------------------------------------------

    const list = async (req, res, next) => {
        try {
            const result = await listTicketsFn({
                ...getContext(req),

                status: req.query.status,

                priority: req.query.priority,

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

    // -----------------------------------------------
    // TICKET DETAILS
    // -----------------------------------------------

    const details = async (req, res, next) => {
        try {
            const result = await getTicketDetailsFn({
                ...getContext(req),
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

    // -----------------------------------------------
    // UPDATE STATUS
    // -----------------------------------------------

    const updateStatus = async (req, res, next) => {
        try {
            const result = await updateTicketStatusFn({
                ...getContext(req),

                ticketId: req.params.ticketId,

                newStatus: req.body?.status,

                note: req.body?.note ?? null
            });

            return res.status(200).json({
                success: true,

                message: result.changed
                    ? 'Ticket status updated successfully.'
                    : 'Ticket already has the requested status.',

                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    // -----------------------------------------------
    // ADD COMMENT
    // -----------------------------------------------

    const addComment = async (req, res, next) => {
        try {
            const result = await addTicketCommentFn({
                ...getContext(req),

                ticketId: req.params.ticketId,

                body: req.body?.body
            });

            return res.status(201).json({
                success: true,

                message: 'Ticket comment added successfully.',

                data: result
            });

        } catch (error) {
            return next(error);
        }
    };

    // -----------------------------------------------
    // GET COMMENTS
    // -----------------------------------------------

    const comments = async (req, res, next) => {
        try {
            const result = await getTicketCommentsFn({
                ...getContext(req),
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
        list,
        details,
        updateStatus,
        addComment,
        comments
    };
};


export const ticketLifecycleController =
    createTicketLifecycleController();