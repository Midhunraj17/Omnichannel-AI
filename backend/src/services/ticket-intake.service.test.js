import test from 'node:test';
import assert from 'node:assert/strict';

import { pool } from '../config/database.js';

import {
    createTicketFromConversation
} from './ticket-intake.service.js';


const IDS = {
    organization: '11111111-1111-4111-8111-111111111111',
    member: '22222222-2222-4222-8222-222222222222',
    conversation: '33333333-3333-4333-8333-333333333333',
    intake: '44444444-4444-4444-8444-444444444444',
    ticket: '55555555-5555-4555-8555-555555555555'
};


const makeTicket = (overrides = {}) => ({
    id: IDS.ticket,
    organization_id: IDS.organization,
    conversation_id: IDS.conversation,
    created_by_member_id: IDS.member,
    intake_request_id: IDS.intake,
    title: 'Unable to access account',
    description: 'Customer cannot log in.',
    category: 'technical',
    priority: 'medium',
    severity: 'medium',
    priority_score: 50,
    status: 'open',
    sla_due_at: new Date(),
    ...overrides
});


const makeContext = (overrides = {}) => ({
    organizationId: IDS.organization,
    memberId: IDS.member,
    conversationId: IDS.conversation,
    intakeRequestId: IDS.intake,
    title: 'Unable to access account',
    description: 'Customer cannot log in.',
    category: 'technical',
    priority: 'medium',
    autoAssign: false,
    ...overrides
});


const createMockClient = ({
    conversationRows = [{ id: IDS.conversation, status: 'open' }],
    memberRows = [{ id: IDS.member }],
    insertRows = [makeTicket()],
    existingRows = [],
    throwOnInsert = false
} = {}) => {

    const queries = [];

    const client = {

        queries,

        released: false,

        async query(sql, params = []) {

            const normalized = sql
                .replace(/\s+/g, ' ')
                .trim()
                .toUpperCase();

            queries.push({
                sql: normalized,
                params
            });


            if (normalized === 'BEGIN') {
                return { rows: [], rowCount: 0 };
            }


            if (normalized === 'COMMIT') {
                return { rows: [], rowCount: 0 };
            }


            if (normalized === 'ROLLBACK') {
                return { rows: [], rowCount: 0 };
            }


            if (normalized.includes('FROM PUBLIC.CONVERSATIONS')) {

                return {
                    rows: conversationRows,
                    rowCount: conversationRows.length
                };

            }


            if (normalized.includes('FROM PUBLIC.ORGANIZATION_MEMBERS')) {

                return {
                    rows: memberRows,
                    rowCount: memberRows.length
                };

            }


            if (normalized.includes('INSERT INTO PUBLIC.TICKETS')) {

                if (throwOnInsert) {
                    throw new Error('Simulated ticket insertion failure.');
                }

                return {
                    rows: insertRows,
                    rowCount: insertRows.length
                };

            }


            if (
                normalized.includes('FROM PUBLIC.TICKETS') &&
                normalized.includes('INTAKE_REQUEST_ID')
            ) {

                return {
                    rows: existingRows,
                    rowCount: existingRows.length
                };

            }


            throw new Error(
                `Unexpected SQL query in test: ${normalized}`
            );

        },

        release() {
            this.released = true;
        }

    };


    return client;

};


const withMockClient = async (client, callback) => {

    const originalConnect = pool.connect;

    pool.connect = async () => client;

    try {

        return await callback();

    } finally {

        pool.connect = originalConnect;

    }

};


const assertStatusCode = (error, expectedStatus) => {

    assert.equal(error.statusCode, expectedStatus);

};


test('creates a ticket successfully', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        const result = await createTicketFromConversation(
            makeContext()
        );

        assert.equal(result.created, true);

        assert.equal(result.idempotent, false);

        assert.equal(result.ticket.id, IDS.ticket);

        assert.equal(result.routing.assigned, false);

    });

    assert.equal(client.released, true);

    assert.ok(
        client.queries.some(q => q.sql === 'BEGIN')
    );

    assert.ok(
        client.queries.some(q => q.sql === 'COMMIT')
    );

});


test('creates a ticket with default priority configuration', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        const result = await createTicketFromConversation(
            makeContext({
                priority: 'low'
            })
        );

        assert.equal(result.created, true);

        const insert = client.queries.find(
            q => q.sql.includes('INSERT INTO PUBLIC.TICKETS')
        );

        assert.ok(insert);

        assert.equal(insert.params[7], 'low');

        assert.equal(insert.params[8], 'low');

        assert.equal(insert.params[9], 20);

        assert.equal(insert.params[10], 72);

    });

});


test('creates an urgent ticket with the correct priority score', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        await createTicketFromConversation(
            makeContext({
                priority: 'urgent'
            })
        );

        const insert = client.queries.find(
            q => q.sql.includes('INSERT INTO PUBLIC.TICKETS')
        );

        assert.equal(insert.params[7], 'urgent');

        assert.equal(insert.params[8], 'critical');

        assert.equal(insert.params[9], 95);

        assert.equal(insert.params[10], 1);

    });

});


test('normalizes ticket category', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        await createTicketFromConversation(
            makeContext({
                category: 'Technical Support / Login'
            })
        );

        const insert = client.queries.find(
            q => q.sql.includes('INSERT INTO PUBLIC.TICKETS')
        );

        assert.equal(
            insert.params[6],
            'technical_support_login'
        );

    });

});


test('trims ticket title and description', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        await createTicketFromConversation(
            makeContext({
                title: '  Login problem  ',
                description: '  Unable to log in.  '
            })
        );

        const insert = client.queries.find(
            q => q.sql.includes('INSERT INTO PUBLIC.TICKETS')
        );

        assert.equal(insert.params[4], 'Login problem');

        assert.equal(insert.params[5], 'Unable to log in.');

    });

});


test('rejects invalid organization identifier', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                organizationId: 'invalid'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects invalid member identifier', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                memberId: 'invalid'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects invalid conversation identifier', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                conversationId: 'invalid'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects invalid idempotency identifier', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                intakeRequestId: 'invalid'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects empty ticket title', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                title: '   '
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects ticket title exceeding 200 characters', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                title: 'A'.repeat(201)
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects descriptions exceeding 10000 characters', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                description: 'A'.repeat(10001)
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects unsupported ticket priority', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                priority: 'extreme'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects invalid severity', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                severity: 'blocker'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects invalid priority score', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                priorityScore: 150
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects non-boolean autoAssign', async () => {

    await assert.rejects(

        () => createTicketFromConversation(
            makeContext({
                autoAssign: 'yes'
            })
        ),

        error => {
            assertStatusCode(error, 400);
            return true;
        }

    );

});


test('rejects conversation belonging to another organization', async () => {

    const client = createMockClient({
        conversationRows: []
    });

    await withMockClient(client, async () => {

        await assert.rejects(

            () => createTicketFromConversation(
                makeContext()
            ),

            error => {
                assertStatusCode(error, 404);
                return true;
            }

        );

    });

    assert.equal(client.released, true);

    assert.ok(
        client.queries.some(q => q.sql === 'ROLLBACK')
    );

});


test('rejects inactive or unauthorized organization member', async () => {

    const client = createMockClient({
        memberRows: []
    });

    await withMockClient(client, async () => {

        await assert.rejects(

            () => createTicketFromConversation(
                makeContext()
            ),

            error => {
                assertStatusCode(error, 403);
                return true;
            }

        );

    });

    assert.ok(
        client.queries.some(q => q.sql === 'ROLLBACK')
    );

});


test('rejects ticket creation from a closed conversation', async () => {

    const client = createMockClient({
        conversationRows: [
            {
                id: IDS.conversation,
                status: 'closed'
            }
        ]
    });

    await withMockClient(client, async () => {

        await assert.rejects(

            () => createTicketFromConversation(
                makeContext()
            ),

            error => {
                assertStatusCode(error, 409);
                return true;
            }

        );

    });

});


test('rejects ticket creation from a resolved conversation', async () => {

    const client = createMockClient({
        conversationRows: [
            {
                id: IDS.conversation,
                status: 'resolved'
            }
        ]
    });

    await withMockClient(client, async () => {

        await assert.rejects(

            () => createTicketFromConversation(
                makeContext()
            ),

            error => {
                assertStatusCode(error, 409);
                return true;
            }

        );

    });

});


test('returns existing ticket for repeated idempotency request', async () => {

    const existingTicket = makeTicket();

    const client = createMockClient({
        insertRows: [],
        existingRows: [existingTicket]
    });

    await withMockClient(client, async () => {

        const result = await createTicketFromConversation(
            makeContext()
        );

        assert.equal(result.created, false);

        assert.equal(result.idempotent, true);

        assert.equal(result.ticket.id, IDS.ticket);

    });

});


test('rejects reuse of idempotency key for another conversation', async () => {

    const existingTicket = makeTicket({
        conversation_id: '66666666-6666-4666-8666-666666666666'
    });

    const client = createMockClient({
        insertRows: [],
        existingRows: [existingTicket]
    });

    await withMockClient(client, async () => {

        await assert.rejects(

            () => createTicketFromConversation(
                makeContext()
            ),

            error => {
                assertStatusCode(error, 409);
                return true;
            }

        );

    });

});


test('rolls back when ticket insertion fails', async () => {

    const client = createMockClient({
        throwOnInsert: true
    });

    await withMockClient(client, async () => {

        await assert.rejects(

            () => createTicketFromConversation(
                makeContext()
            ),

            /Simulated ticket insertion failure/

        );

    });

    assert.ok(
        client.queries.some(q => q.sql === 'ROLLBACK')
    );

    assert.equal(client.released, true);

});


test('does not invoke routing when autoAssign is disabled', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        const result = await createTicketFromConversation(
            makeContext({
                autoAssign: false
            })
        );

        assert.equal(result.created, true);

        assert.equal(result.routing.assigned, false);

        assert.equal(
            result.routing.reason,
            'automatic_assignment_disabled'
        );

    });

});


test('uses organization-scoped conversation lookup', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        await createTicketFromConversation(
            makeContext()
        );

    });

    const conversationQuery = client.queries.find(
        q => q.sql.includes('FROM PUBLIC.CONVERSATIONS')
    );

    assert.ok(conversationQuery);

    assert.match(
        conversationQuery.sql,
        /ORGANIZATION_ID = \$2/
    );

    assert.deepEqual(
        conversationQuery.params,
        [
            IDS.conversation,
            IDS.organization
        ]
    );

});


test('uses organization-scoped member lookup', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        await createTicketFromConversation(
            makeContext()
        );

    });

    const memberQuery = client.queries.find(
        q => q.sql.includes('FROM PUBLIC.ORGANIZATION_MEMBERS')
    );

    assert.ok(memberQuery);

    assert.match(
        memberQuery.sql,
        /ORGANIZATION_ID = \$2/
    );

    assert.match(
        memberQuery.sql,
        /STATUS = 'ACTIVE'/
    );

});


test('uses organization and intake request for idempotent insertion', async () => {

    const client = createMockClient();

    await withMockClient(client, async () => {

        await createTicketFromConversation(
            makeContext()
        );

    });

    const insertQuery = client.queries.find(
        q => q.sql.includes('INSERT INTO PUBLIC.TICKETS')
    );

    assert.ok(insertQuery);

    assert.match(
        insertQuery.sql,
        /ON CONFLICT/
    );

    assert.match(
        insertQuery.sql,
        /INTAKE_REQUEST_ID/
    );

    assert.deepEqual(
        insertQuery.params.slice(0, 4),
        [
            IDS.organization,
            IDS.conversation,
            IDS.member,
            IDS.intake
        ]
    );

});