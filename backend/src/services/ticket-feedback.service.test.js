import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createTicketFeedbackService
} from './ticket-feedback.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const MEMBER_ID =
    '22222222-2222-4222-8222-222222222222';

const TICKET_ID =
    '33333333-3333-4333-8333-333333333333';


const createMockDatabase = ({
    ticketExists = true
} = {}) => {

    const calls = [];

    const client = {

        query: async (sql, values = []) => {

            calls.push({
                sql,
                values
            });

            if (sql.includes('SELECT') &&
                sql.includes('FROM public.tickets')) {

                return {

                    rowCount: ticketExists ? 1 : 0,

                    rows: ticketExists
                        ? [{
                            id: TICKET_ID,
                            organization_id: ORGANIZATION_ID,
                            status: 'resolved'
                        }]
                        : []

                };

            }

            if (sql.includes('INSERT INTO public.ticket_feedback')) {

                return {

                    rowCount: 1,

                    rows: [{
                        id: '44444444-4444-4444-8444-444444444444',
                        ticket_id: TICKET_ID,
                        feedback_type: 'resolution_quality',
                        rating: 5
                    }]

                };

            }

            if (sql.includes('COUNT(*)')) {

                return {

                    rows: [{
                        total: 1
                    }]

                };

            }

            if (sql.includes('FROM public.ticket_feedback')) {

                return {

                    rows: [{
                        id: '44444444-4444-4444-8444-444444444444',
                        ticket_id: TICKET_ID,
                        rating: 5
                    }]

                };

            }

            return {
                rowCount: 0,
                rows: []
            };

        },

        release: () => {}

    };


    return {

        calls,

        connect: async () => client,

        query: client.query

    };

};


const validContext = {

    ticketId: TICKET_ID,

    organizationId: ORGANIZATION_ID,

    memberId: MEMBER_ID,

    role: 'owner'

};


// ============================================================
// 1. VALID FEEDBACK SUBMISSION
// ============================================================

test(
    'submits valid ticket feedback successfully',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        const result = await service.submitFeedback({

            ...validContext,

            feedbackType: 'resolution_quality',

            rating: 5,

            comments: 'Excellent resolution.'

        });

        assert.equal(result.rating, 5);

        assert.ok(

            db.calls.some(call =>
                call.sql.includes(
                    'INSERT INTO public.ticket_feedback'
                )
            )

        );

    }
);


// ============================================================
// 2. INVALID RATING
// ============================================================

test(
    'rejects feedback ratings outside 1 to 5',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                feedbackType: 'resolution_quality',

                rating: 6

            }),

            {
                statusCode: 400
            }

        );

        assert.equal(db.calls.length, 0);

    }
);


// ============================================================
// 3. INVALID FEEDBACK TYPE
// ============================================================

test(
    'rejects invalid feedback types',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                feedbackType: 'unknown',

                rating: 4

            }),

            {
                statusCode: 400
            }

        );

    }
);


// ============================================================
// 4. EMPTY FEEDBACK
// ============================================================

test(
    'rejects empty feedback submissions',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                feedbackType: 'general'

            }),

            {
                statusCode: 400
            }

        );

    }
);


// ============================================================
// 5. INVALID TICKET ID
// ============================================================

test(
    'rejects invalid ticket IDs',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                ticketId: 'invalid',

                feedbackType: 'general',

                rating: 3

            }),

            {
                statusCode: 400
            }

        );

    }
);


// ============================================================
// 6. UNAUTHORIZED ROLE
// ============================================================

test(
    'rejects unauthorized organization roles',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                role: 'developer',

                feedbackType: 'general',

                rating: 3

            }),

            {
                statusCode: 403
            }

        );

    }
);


// ============================================================
// 7. TICKET NOT FOUND
// ============================================================

test(
    'rejects feedback for inaccessible tickets',
    async () => {

        const db = createMockDatabase({
            ticketExists: false
        });

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                feedbackType: 'general',

                rating: 3

            }),

            {
                statusCode: 404
            }

        );

    }
);


// ============================================================
// 8. BOOLEAN VALIDATION
// ============================================================

test(
    'rejects invalid suggestion acceptance values',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                feedbackType: 'suggestion_helpfulness',

                suggestionAccepted: 'yes'

            }),

            {
                statusCode: 400
            }

        );

    }
);


// ============================================================
// 9. FEEDBACK RETRIEVAL
// ============================================================

test(
    'retrieves ticket feedback with pagination',
    async () => {

        const db = createMockDatabase();

        const service =
            createTicketFeedbackService({ db });

        const result = await service.getTicketFeedback({

            ...validContext,

            page: 1,

            limit: 20

        });

        assert.equal(result.feedback.length, 1);

        assert.equal(result.pagination.total, 1);

        assert.equal(result.pagination.page, 1);

    }
);


// ============================================================
// 10. TRANSACTION ROLLBACK
// ============================================================

test(
    'rolls back feedback submission when database insertion fails',
    async () => {

        const calls = [];

        const client = {

            query: async (sql) => {

                calls.push(sql);

                if (sql.includes('INSERT INTO public.ticket_feedback')) {

                    throw new Error('Database insertion failed.');

                }

                if (
                    sql.includes('FROM public.tickets')
                ) {

                    return {

                        rowCount: 1,

                        rows: [{
                            id: TICKET_ID,
                            status: 'resolved'
                        }]

                    };

                }

                return {
                    rowCount: 0,
                    rows: []
                };

            },

            release: () => {}

        };

        const db = {

            connect: async () => client

        };

        const service =
            createTicketFeedbackService({ db });

        await assert.rejects(

            () => service.submitFeedback({

                ...validContext,

                feedbackType: 'general',

                rating: 4

            }),

            /Database insertion failed/

        );

        assert.ok(
            calls.includes('BEGIN')
        );

        assert.ok(
            calls.includes('ROLLBACK')
        );

    }
);