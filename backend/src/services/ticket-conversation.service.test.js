import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createTicketConversationService
} from './ticket-conversation.service.js';

const ORG = '11111111-1111-4111-8111-111111111111';
const MEMBER = '22222222-2222-4222-8222-222222222222';
const CONVERSATION = '33333333-3333-4333-8333-333333333333';
const TICKET = '44444444-4444-4444-8444-444444444444';

const createMock = (responses = []) => {
    const calls = [];

    const queryFn = async (sql, params) => {
        calls.push({ sql, params });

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

test('lists tickets linked to a conversation within the organization', async () => {
    const ticket = { id: TICKET };

    const mock = createMock([
        {
            rows: [ticket],
            rowCount: 1
        }
    ]);

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    const result = await service.getTicketsByConversation({
        conversationId: CONVERSATION,
        organizationId: ORG,
        memberId: MEMBER,
        role: 'owner'
    });

    assert.deepEqual(result, [ticket]);
    assert.equal(mock.calls.length, 1);

    assert.deepEqual(mock.calls[0].params, [
        CONVERSATION,
        ORG,
        MEMBER,
        'owner'
    ]);

    assert.match(
        mock.calls[0].sql,
        /t\.organization_id = \$2/
    );

    assert.match(
        mock.calls[0].sql,
        /t\.conversation_id = \$1/
    );
});

test('restricts support agents to tickets assigned to them', async () => {
    const mock = createMock([
        {
            rows: [],
            rowCount: 0
        }
    ]);

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    await service.getTicketsByConversation({
        conversationId: CONVERSATION,
        organizationId: ORG,
        memberId: MEMBER,
        role: 'support_agent'
    });

    assert.match(
        mock.calls[0].sql,
        /sa\.organization_member_id = \$3/
    );
});

test('rejects invalid conversation IDs', async () => {
    const mock = createMock();

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    await assert.rejects(
        service.getTicketsByConversation({
            conversationId: 'invalid',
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

test('rejects invalid authorization context', async () => {
    const mock = createMock();

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    await assert.rejects(
        service.getTicketsByConversation({
            conversationId: CONVERSATION,
            organizationId: ORG,
            memberId: MEMBER,
            role: 'customer'
        }),
        {
            statusCode: 403
        }
    );

    assert.equal(mock.calls.length, 0);
});

test('retrieves authorized ticket conversation and messages', async () => {
    const ticket = {
        ticket_id: TICKET,
        organization_id: ORG,
        linked_conversation_id: CONVERSATION,
        title: 'Login issue',
        ticket_status: 'open',
        priority: 'high',
        assigned_agent_id: null,
        chatbot_id: '55555555-5555-4555-8555-555555555555',
        conversation_status: 'active',
        customer_identifier: 'customer-1',
        started_at: new Date(),
        last_message_at: new Date(),
        closed_at: null
    };

    const messages = [
        {
            id: 'message-1',
            sender_type: 'customer',
            content: 'I cannot log in.'
        },
        {
            id: 'message-2',
            sender_type: 'bot',
            content: 'I can help.'
        }
    ];

    const mock = createMock([
        {
            rows: [ticket],
            rowCount: 1
        },
        {
            rows: messages,
            rowCount: 2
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
    assert.equal(result.conversation.id, CONVERSATION);
    assert.deepEqual(result.messages, messages);

    assert.equal(mock.calls.length, 2);

    assert.deepEqual(mock.calls[0].params, [
        TICKET,
        ORG,
        MEMBER,
        'owner'
    ]);

    assert.deepEqual(mock.calls[1].params, [
        CONVERSATION,
        ORG,
        100
    ]);
});

test('does not retrieve messages when ticket access is denied', async () => {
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

test('caps conversation history to 100 messages', async () => {
    const ticket = {
        ticket_id: TICKET,
        organization_id: ORG,
        linked_conversation_id: CONVERSATION,
        title: 'Issue',
        ticket_status: 'open',
        priority: 'medium',
        assigned_agent_id: null,
        chatbot_id: '55555555-5555-4555-8555-555555555555',
        conversation_status: 'active',
        customer_identifier: null,
        started_at: null,
        last_message_at: null,
        closed_at: null
    };

    const mock = createMock([
        {
            rows: [ticket],
            rowCount: 1
        },
        {
            rows: [],
            rowCount: 0
        }
    ]);

    const service = createTicketConversationService({
        queryFn: mock.queryFn
    });

    await service.getConversationByTicket({
        ticketId: TICKET,
        organizationId: ORG,
        memberId: MEMBER,
        role: 'admin',
        limit: 500
    });

    assert.equal(mock.calls[1].params[2], 100);
});

test('rejects invalid ticket IDs without querying database', async () => {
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