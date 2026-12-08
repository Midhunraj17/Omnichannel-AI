import test from 'node:test';
import assert from 'node:assert/strict';

import {
    api,
    setActiveOrganization
} from '../src/lib/api.js';

const ORGANIZATION =
    '11111111-1111-4111-8111-111111111111';

const TICKET =
    '22222222-2222-4222-8222-222222222222';

const originalFetch = globalThis.fetch;

test('ticket details endpoint uses the selected organization', async () => {
    setActiveOrganization(ORGANIZATION);

    let capturedUrl;
    let capturedHeaders;

    globalThis.fetch = async (url, options) => {
        capturedUrl = new URL(url);
        capturedHeaders = options.headers;

        return {
            ok: true,
            status: 200,
            json: async () => ({
                success: true,
                data: {
                    ticket: { id: TICKET },
                    comments: [],
                    statusHistory: []
                }
            })
        };
    };

    try {
        const result = await api.ticket(
            'test-token',
            TICKET
        );

        assert.equal(result.ticket.id, TICKET);

        assert.ok(
            capturedUrl.pathname.endsWith(`/tickets/${TICKET}`)
        );

        assert.equal(
            capturedHeaders['X-Organization-Id'],
            ORGANIZATION
        );

        assert.equal(
            capturedHeaders.Authorization,
            'Bearer test-token'
        );
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('conversation endpoint requests a bounded message history', async () => {
    setActiveOrganization(ORGANIZATION);

    let capturedUrl;

    globalThis.fetch = async (url) => {
        capturedUrl = new URL(url);

        return {
            ok: true,
            status: 200,
            json: async () => ({
                success: true,
                data: {
                    ticket: { id: TICKET },
                    conversation: null,
                    messages: [],
                    messagePagination: {
                        limit: 100,
                        total: 0
                    }
                }
            })
        };
    };

    try {
        const result = await api.conversation(
            'test-token',
            TICKET,
            100
        );

        assert.equal(result.conversation, null);

        assert.deepEqual(result.messages, []);

        assert.equal(
            capturedUrl.searchParams.get('limit'),
            '100'
        );

        assert.ok(
            capturedUrl.pathname.endsWith(
                `/tickets/${TICKET}/conversation`
            )
        );
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('conversation endpoint preserves API errors', async () => {
    setActiveOrganization(ORGANIZATION);

    globalThis.fetch = async () => ({
        ok: false,
        status: 404,
        json: async () => ({
            success: false,
            message: 'Ticket not found or access denied.'
        })
    });

    try {
        await assert.rejects(
            api.conversation('test-token', TICKET),
            {
                message: 'Ticket not found or access denied.'
            }
        );
    } finally {
        globalThis.fetch = originalFetch;
    }
});