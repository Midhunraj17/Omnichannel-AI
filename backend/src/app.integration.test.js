import test, {
    before,
    after
} from 'node:test';

import assert from 'node:assert/strict';

// -----------------------------------------------------
// TEST ENVIRONMENT
// Set required variables before importing the app.
// -----------------------------------------------------

process.env.NODE_ENV = 'test';

process.env.PORT = '0';

process.env.AI_SERVICE_URL =
    'http://127.0.0.1:8000';

process.env.AI_SERVICE_API_KEY =
    'integration-test-key';

process.env.FRONTEND_URL =
    'https://customer.example.com';

process.env.FRONTEND_URLS =
    'https://agent.example.com';


// Import the actual Express application.
const { default: app } = await import('./app.js');

let server;

let baseUrl;


// -----------------------------------------------------
// HTTP SERVER LIFECYCLE
// -----------------------------------------------------

before(async () => {

    server = app.listen(0, '127.0.0.1');

    await new Promise((resolve, reject) => {

        server.once('listening', resolve);

        server.once('error', reject);

    });

    const address = server.address();

    assert.ok(address);

    baseUrl = `http://127.0.0.1:${address.port}`;

});


after(async () => {

    if (!server) {
        return;
    }

    await new Promise((resolve, reject) => {

        server.close((error) => {

            if (error) {
                reject(error);
                return;
            }

            resolve();

        });

    });

});


// -----------------------------------------------------
// PHASE 8.10: API HEALTH CHECK
// -----------------------------------------------------

test(
    'GET /api/v1/health returns operational status',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`
        );

        assert.equal(response.status, 200);

        const body = await response.json();

        assert.equal(body.success, true);

        assert.equal(
            body.message,
            'Omnichannel Backend is operational'
        );

        assert.equal(
            body.service,
            'Backend API'
        );

    }
);


// -----------------------------------------------------
// SECURITY HEADERS
// -----------------------------------------------------

test(
    'API responses include Helmet security headers',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`
        );

        assert.equal(response.status, 200);

        assert.ok(
            response.headers.get('x-content-type-options'),
            'X-Content-Type-Options header missing'
        );

        assert.ok(
            response.headers.get('x-frame-options'),
            'X-Frame-Options header missing'
        );

        assert.ok(
            response.headers.get('content-security-policy'),
            'Content-Security-Policy header missing'
        );

    }
);


// -----------------------------------------------------
// CORS: CUSTOMER FRONTEND
// -----------------------------------------------------

test(
    'CORS allows the configured customer frontend',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`,
            {
                headers: {
                    Origin: 'https://customer.example.com'
                }
            }
        );

        assert.equal(response.status, 200);

        assert.equal(
            response.headers.get(
                'access-control-allow-origin'
            ),
            'https://customer.example.com'
        );

    }
);


// -----------------------------------------------------
// CORS: AGENT FRONTEND
// -----------------------------------------------------

test(
    'CORS allows the configured agent dashboard',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`,
            {
                headers: {
                    Origin: 'https://agent.example.com'
                }
            }
        );

        assert.equal(response.status, 200);

        assert.equal(
            response.headers.get(
                'access-control-allow-origin'
            ),
            'https://agent.example.com'
        );

    }
);


// -----------------------------------------------------
// CORS: UNAUTHORIZED ORIGIN
// -----------------------------------------------------

test(
    'CORS rejects an unconfigured frontend origin',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`,
            {
                headers: {
                    Origin: 'https://malicious.example.com'
                }
            }
        );

        assert.equal(response.status, 403);

        const body = await response.json();

        assert.equal(body.success, false);

        assert.equal(
            body.message,
            'Origin https://malicious.example.com is not allowed by CORS'
        );

        assert.equal(
            response.headers.get(
                'access-control-allow-origin'
            ),
            null
        );

    }
);


// -----------------------------------------------------
// SERVER-TO-SERVER REQUEST
// -----------------------------------------------------

test(
    'API accepts requests without browser Origin headers',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`
        );

        assert.equal(response.status, 200);

        const body = await response.json();

        assert.equal(body.success, true);

    }
);


// -----------------------------------------------------
// UNKNOWN ROUTE HANDLING
// -----------------------------------------------------

test(
    'Unknown API endpoints return structured 404 responses',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/unknown-endpoint`
        );

        assert.equal(response.status, 404);

        const body = await response.json();

        assert.equal(body.success, false);

        assert.equal(
            body.message,
            'Route not found: /api/v1/unknown-endpoint'
        );

    }
);


// -----------------------------------------------------
// HTTP METHOD VALIDATION
// -----------------------------------------------------

test(
    'Health endpoint does not expose unsupported POST behavior',
    async () => {

        const response = await fetch(
            `${baseUrl}/api/v1/health`,
            {
                method: 'POST'
            }
        );

        assert.equal(response.status, 404);

    }
);