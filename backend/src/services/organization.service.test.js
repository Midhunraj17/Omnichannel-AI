import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createRequireOrganization
} from '../middleware/organization.middleware.js';


test('organization middleware rejects missing organization ID', async () => {
    const middleware = createRequireOrganization(
        async () => null
    );

    const req = {
        headers: {},
        auth: {
            userId: 'user-1'
        }
    };

    let responseStatus;
    let responseBody;

    const res = {
        status(code) {
            responseStatus = code;
            return this;
        },

        json(body) {
            responseBody = body;
            return this;
        }
    };

    await middleware(req, res, () => {});

    assert.equal(responseStatus, 400);
    assert.equal(responseBody.success, false);
});


test('organization middleware rejects non-member', async () => {
    const middleware = createRequireOrganization(
        async () => null
    );

    const req = {
        headers: {
            'x-organization-id':
                '11111111-1111-4111-8111-111111111111'
        },
        auth: {
            userId: 'user-1'
        }
    };

    let responseStatus;

    const res = {
        status(code) {
            responseStatus = code;
            return this;
        },

        json() {
            return this;
        }
    };

    await middleware(req, res, () => {});

    assert.equal(responseStatus, 403);
});


test('organization middleware accepts active membership', async () => {
    const middleware = createRequireOrganization(
        async (userId, organizationId) => ({
            id: 'member-1',
            organization_id: organizationId,
            user_id: userId,
            role: 'support_agent',
            status: 'active'
        })
    );

    const req = {
        headers: {
            'x-organization-id':
                '11111111-1111-4111-8111-111111111111'
        },
        auth: {
            userId: 'user-1'
        }
    };

    let nextCalled = false;

    const res = {
        status() {
            return this;
        },

        json() {
            return this;
        }
    };

    await middleware(req, res, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(req.organization.role, 'support_agent');
});