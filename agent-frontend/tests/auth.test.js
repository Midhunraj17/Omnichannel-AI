import test from 'node:test';
import assert from 'node:assert/strict';

import {
    signInWithEmail,
    signOutUser,
    getCurrentSession
} from '../src/lib/auth.js';


test('auth module exposes required authentication functions', async () => {
    assert.equal(typeof signInWithEmail, 'function');
    assert.equal(typeof signOutUser, 'function');
    assert.equal(typeof getCurrentSession, 'function');
});


test('authentication functions reject when Supabase is not configured', async () => {
    await assert.rejects(
        () => getCurrentSession(),
        /Supabase authentication is not configured/
    );

    await assert.rejects(
        () => signInWithEmail(
            'agent@example.com',
            'password'
        ),
        /Supabase authentication is not configured/
    );

    await assert.rejects(
        () => signOutUser(),
        /Supabase authentication is not configured/
    );
});