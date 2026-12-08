import test from 'node:test';
import assert from 'node:assert/strict';

import { pool } from '../config/database.js';

import {
    getAgentQueue
} from './ticket-dashboard.service.js';

const organizationId =
    '11111111-1111-4111-8111-111111111111';

const memberId =
    '22222222-2222-4222-8222-222222222222';

const context = {
    organizationId,
    memberId,
    role: 'owner'
};

const withMock = async (callback) => {
    const calls = [];

    const originalQuery = pool.query;

    pool.query = async (sql, params = []) => {
        calls.push({
            sql: sql.replace(/\s+/g, ' ').trim(),
            params
        });

        if (/COUNT\(\*\)::INTEGER AS total/i.test(sql)) {
            return {
                rows: [{ total: 2 }],
                rowCount: 1
            };
        }

        return {
            rows: [
                { id: 'ticket-1', title: 'Payment issue' },
                { id: 'ticket-2', title: 'Payment failure' }
            ],
            rowCount: 2
        };
    };

    try {
        await callback(calls);
    } finally {
        pool.query = originalQuery;
    }
};

test('queue search applies server-side search to SQL', async () => {
    await withMock(async (calls) => {
        const result = await getAgentQueue({
            ...context,
            search: 'payment'
        });

        assert.equal(result.tickets.length, 2);

        assert.ok(
            calls[0].sql.includes('POSITION(')
        );

        assert.ok(
            calls[0].sql.includes('LOWER(COALESCE(t.title')
        );

        assert.ok(
            calls[0].sql.includes('customer_identifier')
        );

        assert.equal(
            calls[0].params.at(-1),
            'payment'
        );

        assert.equal(calls.length, 2);
    });
});

test('queue search combines search with status and priority filters', async () => {
    await withMock(async (calls) => {
        await getAgentQueue({
            ...context,
            search: 'payment',
            status: 'open',
            priority: 'urgent'
        });

        const sql = calls[0].sql;

        assert.ok(sql.includes('t.status ='));
        assert.ok(sql.includes('t.priority ='));
        assert.ok(sql.includes('POSITION('));

        assert.deepEqual(
            calls[0].params.slice(3),
            ['open', 'urgent', 'payment']
        );
    });
});

test('queue search is case-insensitive', async () => {
    await withMock(async (calls) => {
        await getAgentQueue({
            ...context,
            search: 'PAYMENT'
        });

        assert.equal(
            calls[0].params.at(-1),
            'payment'
        );
    });
});

test('queue search rejects queries exceeding 120 characters', async () => {
    await withMock(async (calls) => {
        await assert.rejects(
            getAgentQueue({
                ...context,
                search: 'a'.repeat(121)
            }),
            { statusCode: 400 }
        );

        assert.equal(calls.length, 0);
    });
});

test('empty search does not add search SQL conditions', async () => {
    await withMock(async (calls) => {
        await getAgentQueue({
            ...context,
            search: '   '
        });

        assert.ok(
            !calls[0].sql.includes('POSITION(')
        );

        assert.equal(calls.length, 2);
    });
});

test('queue search retains pagination', async () => {
    await withMock(async (calls) => {
        const result = await getAgentQueue({
            ...context,
            search: 'payment',
            page: 2,
            limit: 10
        });

        assert.equal(result.pagination.page, 2);
        assert.equal(result.pagination.limit, 10);
        assert.equal(result.pagination.total, 2);

        assert.deepEqual(
            calls[1].params.slice(-2),
            [10, 10]
        );
    });
});