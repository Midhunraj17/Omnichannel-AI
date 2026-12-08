import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createCorsOptions
} from './cors.js';

test('allows the existing frontend origin', () => {

    const options = createCorsOptions({
        frontendUrl: 'http://localhost:5173'
    });

    options.origin(
        'http://localhost:5173',
        (error, allowed) => {
            assert.equal(error, null);
            assert.equal(allowed, true);
        }
    );

});

test('allows the agent dashboard origin', () => {

    const options = createCorsOptions({
        frontendUrls: [
            'http://localhost:5175'
        ]
    });

    options.origin(
        'http://localhost:5175',
        (error, allowed) => {
            assert.equal(error, null);
            assert.equal(allowed, true);
        }
    );

});

test('allows multiple configured frontend origins', () => {

    const options = createCorsOptions({
        frontendUrl: 'http://localhost:5173',

        frontendUrls: [
            'http://localhost:5175',
            'http://127.0.0.1:5175'
        ]
    });

    const origins = [
        'http://localhost:5173',
        'http://localhost:5175',
        'http://127.0.0.1:5175'
    ];

    for (const origin of origins) {

        options.origin(origin, (error, allowed) => {
            assert.equal(error, null);
            assert.equal(allowed, true);
        });

    }

});

test('rejects unconfigured frontend origins', () => {

    const options = createCorsOptions({
        frontendUrl: 'http://localhost:5173'
    });

    options.origin(
        'http://malicious.example',
        (error, allowed) => {
            assert.ok(error);
            assert.equal(allowed, undefined);
            assert.equal(error.statusCode, 403);
        }
    );

});

test('allows requests without an origin header', () => {

    const options = createCorsOptions({
        frontendUrl: 'http://localhost:5173'
    });

    options.origin(undefined, (error, allowed) => {
        assert.equal(error, null);
        assert.equal(allowed, true);
    });

});

test('uses localhost 5173 as fallback when no origins are configured', () => {

    const options = createCorsOptions();

    options.origin(
        'http://localhost:5173',
        (error, allowed) => {
            assert.equal(error, null);
            assert.equal(allowed, true);
        }
    );

});