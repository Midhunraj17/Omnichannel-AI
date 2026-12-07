import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ROLES = ['owner', 'admin', 'support_agent'];

const createError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const validateContext = ({
    organizationId,
    memberId,
    role
}) => {
    if (
        !UUID_REGEX.test(organizationId ?? '') ||
        !UUID_REGEX.test(memberId ?? '')
    ) {
        throw createError('Invalid organization authorization context.', 403);
    }

    if (!VALID_ROLES.includes(role)) {
        throw createError('Unauthorized ticket operation.', 403);
    }
};

const validateId = (id, label) => {
    if (!UUID_REGEX.test(id ?? '')) {
        throw createError(`Invalid ${label}.`, 400);
    }
};

export const createTicketConversationService = ({
    queryFn = (...args) => pool.query(...args)
} = {}) => {

    // -------------------------------------------------
    // GET ALL TICKETS LINKED TO A CONVERSATION
    // -------------------------------------------------

    const getTicketsByConversation = async ({
        conversationId,
        organizationId,
        memberId,
        role
    }) => {
        validateContext({ organizationId, memberId, role });
        validateId(conversationId, 'conversation ID');

        const result = await queryFn(
            `
                SELECT
                    t.*

                FROM public.tickets t

                WHERE t.conversation_id = $1

                  AND t.organization_id = $2

                  AND (
                      $4 IN ('owner', 'admin')

                      OR EXISTS (
                          SELECT 1

                          FROM public.support_agents sa

                          WHERE sa.id = t.assigned_agent_id

                            AND sa.organization_member_id = $3
                      )
                  )

                ORDER BY t.created_at DESC;
            `,
            [
                conversationId,
                organizationId,
                memberId,
                role
            ]
        );

        return result.rows;
    };

    // -------------------------------------------------
    // GET CONVERSATION AND MESSAGES FROM A TICKET
    // -------------------------------------------------

    const getConversationByTicket = async ({
        ticketId,
        organizationId,
        memberId,
        role,
        limit = 100
    }) => {
        validateContext({ organizationId, memberId, role });
        validateId(ticketId, 'ticket ID');

        const safeLimit = Math.min(
            Math.max(Number.parseInt(limit, 10) || 100, 1),
            100
        );

        // Verify ticket authorization and conversation link.
        const ticketResult = await queryFn(
            `
                SELECT
                    t.id AS ticket_id,
                    t.organization_id,
                    t.conversation_id,
                    t.title,
                    t.status AS ticket_status,
                    t.priority,
                    t.assigned_agent_id,

                    c.id AS linked_conversation_id,
                    c.chatbot_id,
                    c.status AS conversation_status,
                    c.customer_identifier,
                    c.started_at,
                    c.last_message_at,
                    c.closed_at

                FROM public.tickets t

                INNER JOIN public.conversations c
                    ON c.id = t.conversation_id
                   AND c.organization_id = t.organization_id

                WHERE t.id = $1

                  AND t.organization_id = $2

                  AND (
                      $4 IN ('owner', 'admin')

                      OR EXISTS (
                          SELECT 1

                          FROM public.support_agents sa

                          WHERE sa.id = t.assigned_agent_id

                            AND sa.organization_member_id = $3
                      )
                  )

                LIMIT 1;
            `,
            [
                ticketId,
                organizationId,
                memberId,
                role
            ]
        );

        if (ticketResult.rowCount === 0) {
            throw createError(
                'Ticket not found, conversation unavailable, or access denied.',
                404
            );
        }

        const ticket = ticketResult.rows[0];

        // Retrieve messages only after authorization succeeds.
        const messagesResult = await queryFn(
            `
                SELECT
                    m.id,
                    m.sender_type,
                    m.sender_member_id,
                    m.content,
                    m.created_at

                FROM public.messages m

                INNER JOIN public.conversations c
                    ON c.id = m.conversation_id

                WHERE c.id = $1

                  AND c.organization_id = $2

                ORDER BY m.created_at ASC, m.id ASC

                LIMIT $3;
            `,
            [
                ticket.linked_conversation_id,
                organizationId,
                safeLimit
            ]
        );

        return {
            ticket: {
                id: ticket.ticket_id,
                organization_id: ticket.organization_id,
                conversation_id: ticket.linked_conversation_id,
                title: ticket.title,
                status: ticket.ticket_status,
                priority: ticket.priority,
                assigned_agent_id: ticket.assigned_agent_id
            },

            conversation: {
                id: ticket.linked_conversation_id,
                chatbot_id: ticket.chatbot_id,
                status: ticket.conversation_status,
                customer_identifier: ticket.customer_identifier,
                started_at: ticket.started_at,
                last_message_at: ticket.last_message_at,
                closed_at: ticket.closed_at
            },

            messages: messagesResult.rows
        };
    };

    return {
        getTicketsByConversation,
        getConversationByTicket
    };
};

const service = createTicketConversationService();

export const getTicketsByConversation =
    service.getTicketsByConversation;

export const getConversationByTicket =
    service.getConversationByTicket;