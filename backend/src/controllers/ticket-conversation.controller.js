import {
    getTicketsByConversation,
    getConversationByTicket
} from '../services/ticket-conversation.service.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const createTicketConversationController = ({
    getTicketsByConversationFn = getTicketsByConversation,
    getConversationByTicketFn = getConversationByTicket
} = {}) => {

    const getContext = (req) => ({
        organizationId: req.organization?.id,
        memberId: req.organization?.memberId,
        role: req.organization?.role
    });

    const ticketsByConversation = async (req, res, next) => {
        try {
            const conversationId = req.params.conversationId;

            if (!UUID_REGEX.test(conversationId ?? '')) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid conversation ID.'
                });
            }

            const tickets = await getTicketsByConversationFn({
                ...getContext(req),
                conversationId
            });

            return res.status(200).json({
                success: true,
                data: {
                    conversationId,
                    tickets,
                    total: tickets.length
                }
            });

        } catch (error) {
            return next(error);
        }
    };

    const conversationByTicket = async (req, res, next) => {
        try {
            const ticketId = req.params.ticketId;

            if (!UUID_REGEX.test(ticketId ?? '')) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid ticket ID.'
                });
            }

            const result = await getConversationByTicketFn({
                ...getContext(req),
                ticketId,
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
        ticketsByConversation,
        conversationByTicket
    };
};

export const ticketConversationController =
    createTicketConversationController();