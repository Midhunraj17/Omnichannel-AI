import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createTicketConversationService
} from './ticket-conversation.service.js';

const ORG =
    '11111111-1111-4111-8111-111111111111';

const MEMBER =
    '22222222-2222-4222-8222-222222222222';

const TICKET =
    '33333333-3333-4333-8333-333333333333';

const createMock = (responses = []) => {
    const calls = [];

    const queryFn = async (sql, params) => {
        calls.push({
            sql,
            params
        });

        const response = responses.shift();

        if (response instanceof Error) {
            throw response;
        }

        return response ?? {
            rows: [],
            rowCount: 0
        };
    };

    return {
        calls,
        queryFn
    };
};

test('retrieves ticket details without a linked conversation', async () => {
    const ticketRow = {
        ticket_id: TICKET,
        organization_id: ORG,
        conversation_id: null,
        title: 'Standalone support request',
        description: 'Customer requires assistance',
        ticket_status: 'open',
        priority: 'medium',
        assigned_agent_id: null,
        ticket_created_at: new Date(),
        ticket_updated_at: new Date(),
        resolved_at: null,
        closed_at: null,
        linked_conversation_id: null
    };

    const mock = createMock([
        {
            rows: [ticketRow],
            rowCount: 1
        }
    ]);

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    const result = await service.getConversationByTicket({
        ticketId: TICKET,
        organizationId: ORG,
        memberId: MEMBER,
        role: 'owner'
    });

    assert.equal(result.ticket.id, TICKET);

    assert.equal(result.conversation, null);

    assert.deepEqual(result.messages, []);

    assert.equal(result.messagePagination.total, 0);

    // No message query should run without a conversation.
    assert.equal(mock.calls.length, 1);

    assert.match(
        mock.calls[0].sql,
        /LEFT JOIN public\.conversations/
    );
});

test('does not retrieve conversation messages for unauthorized tickets', async () => {
    const mock = createMock([
        {
            rows: [],
            rowCount: 0
        }
    ]);

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    await assert.rejects(
        service.getConversationByTicket({
            ticketId: TICKET,
            organizationId: ORG,
            memberId: MEMBER,
            role: 'support_agent'
        }),
        {
            statusCode: 404
        }
    );

    assert.equal(mock.calls.length, 1);
});

test('rejects invalid ticket IDs without database access', async () => {
    const mock = createMock();

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    await assert.rejects(
        service.getConversationByTicket({
            ticketId: 'invalid',
            organizationId: ORG,
            memberId: MEMBER,
            role: 'owner'
        }),
        {
            statusCode: 400
        }
    );

    assert.equal(mock.calls.length, 0);
});