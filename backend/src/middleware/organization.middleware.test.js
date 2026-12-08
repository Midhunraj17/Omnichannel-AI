import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    createRequireOrganization,
    requireRoles
} from './organization.middleware.js';

const USER_ID =
    '11111111-1111-4111-8111-111111111111';

const ORGANIZATION_ID =
    '22222222-2222-4222-8222-222222222222';

const OTHER_ORGANIZATION_ID =
    '99999999-9999-4999-8999-999999999999';

const MEMBER_ID =
    '33333333-3333-4333-8333-333333333333';

const createResponse = () => {
    const res = {
        statusCode: null,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(data) {
            this.body = data;
            return this;
        }
    };

    return res;
};

const createRequest = (overrides = {}) => ({
    headers: {
        'x-organization-id': ORGANIZATION_ID
    },

    auth: {
        userId: USER_ID
    },

    organization: null,

    ...overrides
});

describe('Organization Membership Authorization', () => {

    it('allows an active organization member', async () => {

        const middleware = createRequireOrganization(
            async (userId, organizationId) => ({
                id: MEMBER_ID,
                user_id: userId,
                organization_id: organizationId,
                role: 'admin',
                status: 'active'
            })
        );

        const req = createRequest();
        const res = createResponse();

        let nextCalled = false;

        await middleware(req, res, () => {
            nextCalled = true;
        });

        assert.equal(nextCalled, true);

        assert.deepEqual(req.organization, {
            id: ORGANIZATION_ID,
            memberId: MEMBER_ID,
            role: 'admin'
        });
    });

    it('rejects a user who is not a member of the requested organization', async () => {

        const middleware = createRequireOrganization(
            async () => null
        );

        const req = createRequest();
        const res = createResponse();

        let nextCalled = false;

        await middleware(req, res, () => {
            nextCalled = true;
        });

        assert.equal(res.statusCode, 403);
        assert.equal(nextCalled, false);
    });

    it('rejects an organization ID with an invalid format', async () => {

        let resolverCalled = false;

        const middleware = createRequireOrganization(
            async () => {
                resolverCalled = true;
                return null;
            }
        );

        const req = createRequest({
            headers: {
                'x-organization-id': 'invalid-id'
            }
        });

        const res = createResponse();

        await middleware(req, res, () => {});

        assert.equal(res.statusCode, 400);
        assert.equal(resolverCalled, false);
    });

    it('rejects requests without an organization ID', async () => {

        const middleware = createRequireOrganization(
            async () => null
        );

        const req = createRequest({
            headers: {}
        });

        const res = createResponse();

        await middleware(req, res, () => {});

        assert.equal(res.statusCode, 400);
    });

    it('uses the authenticated user ID instead of client-supplied identity', async () => {

        let receivedUserId;
        let receivedOrganizationId;

        const middleware = createRequireOrganization(
            async (userId, organizationId) => {

                receivedUserId = userId;
                receivedOrganizationId = organizationId;

                return {
                    id: MEMBER_ID,
                    organization_id: organizationId,
                    role: 'owner'
                };
            }
        );

        const req = createRequest({
            auth: {
                userId: USER_ID
            },

            body: {
                user_id: 'untrusted-user',
                organization_id: OTHER_ORGANIZATION_ID
            }
        });

        const res = createResponse();

        await middleware(req, res, () => {});

        assert.equal(receivedUserId, USER_ID);
        assert.equal(receivedOrganizationId, ORGANIZATION_ID);
    });

    it('forwards unexpected membership resolver errors', async () => {

        const expectedError =
            new Error('Database unavailable');

        const middleware = createRequireOrganization(
            async () => {
                throw expectedError;
            }
        );

        const req = createRequest();
        const res = createResponse();

        let forwardedError;

        await middleware(req, res, (error) => {
            forwardedError = error;
        });

        assert.equal(forwardedError, expectedError);
    });

});

describe('Role-Based Access Control', () => {

    const roles = [
        'owner',
        'admin',
        'support_agent',
        'developer'
    ];

    const managerMiddleware = requireRoles(
        'owner',
        'admin'
    );

    const supportMiddleware = requireRoles(
        'owner',
        'admin',
        'support_agent'
    );

    const execute = (middleware, role) => {

        const req = {
            organization: {
                id: ORGANIZATION_ID,
                memberId: MEMBER_ID,
                role
            }
        };

        const res = createResponse();

        let nextCalled = false;

        middleware(req, res, () => {
            nextCalled = true;
        });

        return {
            req,
            res,
            nextCalled
        };
    };

    it('allows only owners and admins to perform manager operations', () => {

        for (const role of roles) {

            const result = execute(
                managerMiddleware,
                role
            );

            const allowed = [
                'owner',
                'admin'
            ].includes(role);

            assert.equal(
                result.nextCalled,
                allowed,
                `Unexpected manager permission for ${role}`
            );

            if (!allowed) {
                assert.equal(result.res.statusCode, 403);
            }
        }
    });

    it('allows owners, admins and support agents to access helpdesk operations', () => {

        for (const role of roles) {

            const result = execute(
                supportMiddleware,
                role
            );

            const allowed = [
                'owner',
                'admin',
                'support_agent'
            ].includes(role);

            assert.equal(
                result.nextCalled,
                allowed,
                `Unexpected helpdesk permission for ${role}`
            );

            if (!allowed) {
                assert.equal(result.res.statusCode, 403);
            }
        }
    });

    it('rejects role checks when organization context is missing', () => {

        const req = {
            organization: null
        };

        const res = createResponse();

        let nextCalled = false;

        managerMiddleware(req, res, () => {
            nextCalled = true;
        });

        assert.equal(res.statusCode, 500);
        assert.equal(nextCalled, false);
    });

    it('does not allow an unknown role', () => {

        const result = execute(
            supportMiddleware,
            'super_admin'
        );

        assert.equal(result.res.statusCode, 403);
        assert.equal(result.nextCalled, false);
    });

});