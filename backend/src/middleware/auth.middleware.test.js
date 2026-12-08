import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createAuthenticateUser
} from './auth.middleware.js';


const createResponse = () => {
    const response = {
        statusCode: null,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(body) {
            this.body = body;
            return this;
        }
    };

    return response;
};


const createRequest = (authorization) => ({
    headers: authorization
        ? { authorization }
        : {}
});


test('rejects requests without authorization header', async () => {
    const middleware = createAuthenticateUser({});
    const req = createRequest(null);
    const res = createResponse();

    await middleware(req, res, () => {});

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'AUTH_TOKEN_MISSING');
});


test('rejects malformed bearer tokens', async () => {
    const middleware = createAuthenticateUser({});
    const req = createRequest('Basic invalid-token');
    const res = createResponse();

    await middleware(req, res, () => {});

    assert.equal(res.statusCode, 401);
});


test('rejects empty bearer token', async () => {
    const middleware = createAuthenticateUser({});
    const req = createRequest('Bearer ');
    const res = createResponse();

    await middleware(req, res, () => {});

    assert.equal(res.statusCode, 401);
});


test('rejects invalid or expired Supabase token', async () => {
    const authClient = {
        auth: {
            getUser: async () => ({
                data: { user: null },
                error: new Error('Invalid JWT')
            })
        }
    };

    const middleware = createAuthenticateUser(authClient);
    const req = createRequest('Bearer invalid-jwt');
    const res = createResponse();

    await middleware(req, res, () => {});

    assert.equal(res.statusCode, 401);
    assert.equal(
        res.body.code,
        'AUTH_TOKEN_EXPIRED_OR_INVALID'
    );
});


test('accepts valid Supabase token and attaches authenticated user', async () => {
    const authClient = {
        auth: {
            getUser: async (token) => ({
                data: {
                    user: {
                        id: 'user-123',
                        email: 'agent@example.com'
                    }
                },
                error: null
            })
        }
    };

    const middleware = createAuthenticateUser(authClient);
    const req = createRequest('Bearer valid-jwt');
    const res = createResponse();

    let nextCalled = false;

    await middleware(req, res, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(req.auth.userId, 'user-123');
    assert.equal(req.auth.user.email, 'agent@example.com');
});


test('returns service unavailable when Supabase authentication fails', async () => {
    const authClient = {
        auth: {
            getUser: async () => {
                throw new Error('Supabase unavailable');
            }
        }
    };

    const middleware = createAuthenticateUser(authClient);
    const req = createRequest('Bearer valid-jwt');
    const res = createResponse();

    await middleware(req, res, () => {});

    assert.equal(res.statusCode, 503);
    assert.equal(
        res.body.code,
        'AUTH_SERVICE_UNAVAILABLE'
    );
});