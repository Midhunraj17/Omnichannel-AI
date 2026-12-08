import test from 'node:test';

import assert from 'node:assert/strict';

import {

    createTicketResolutionSuggestionService

} from './ticket-resolution-suggestion.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const MEMBER_ID =
    '22222222-2222-4222-8222-222222222222';

const TICKET_ID =
    '33333333-3333-4333-8333-333333333333';

const SUGGESTION_ID =
    '44444444-4444-4444-8444-444444444444';


const validContext = {

    organizationId: ORGANIZATION_ID,

    memberId: MEMBER_ID,

    role: 'owner'

};


const createMockDatabase = ({

    historicalRows = [],

    targetStatus = 'open',

    failHistoricalQuery = false

} = {}) => {

    const calls = [];

    const client = {

        query: async (sql, values = []) => {

            calls.push({

                sql,

                values

            });


            if (

                sql.includes('SELECT') &&

                sql.includes('FROM public.tickets t')

            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            id: TICKET_ID,

                            organization_id: ORGANIZATION_ID,

                            status: targetStatus,

                            title: 'Payment failed'

                        }

                    ]

                };

            }


            if (

                sql.includes('FROM public.ticket_cluster_members target_member')

            ) {

                if (failHistoricalQuery) {

                    throw new Error(
                        'Historical retrieval failed.'
                    );

                }

                return {

                    rowCount: historicalRows.length,

                    rows: historicalRows

                };

            }


            if (

                sql.includes('INSERT INTO public.ticket_resolution_suggestions')

            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            id: SUGGESTION_ID,

                            confidence_score: 0.85,

                            status: 'pending',

                            suggestion_text:
                                'Verify the payment transaction.'

                        }

                    ]

                };

            }


            if (

                sql.includes('UPDATE public.ticket_resolution_suggestions')

            ) {

                return {

                    rowCount: 1,

                    rows: [

                        {

                            id: SUGGESTION_ID,

                            status: values[0]

                        }

                    ]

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


const historicalRows = [

    {

        source_ticket_id:
            '55555555-5555-4555-8555-555555555555',

        source_ticket_title:
            'Payment deducted but order failed',

        category: 'payment',

        subcategory: 'checkout',

        source_status: 'resolved',

        source_comment_id:
            '66666666-6666-4666-8666-666666666666',

        resolution_text:
            'Verified the payment transaction and initiated order reconciliation.',

        similarity_score: 0.85,

        resolved_at: new Date().toISOString()

    }

];


// ============================================================
// 1. GENERATE SUGGESTIONS
// ============================================================

test(

    'generates resolution suggestions from historical tickets',

    async () => {

        const db = createMockDatabase({

            historicalRows

        });

        const service =
            createTicketResolutionSuggestionService({ db });


        const result = await service.generateSuggestions({

            ...validContext,

            ticketId: TICKET_ID

        });


        assert.equal(result.success, true);

        assert.equal(result.total, 1);

        assert.equal(

            result.suggestions[0].status,

            'pending'

        );

    }

);


// ============================================================
// 2. VALIDATE ORGANIZATION ID
// ============================================================

test(

    'rejects invalid organization IDs',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.generateSuggestions({

                ...validContext,

                organizationId: 'invalid',

                ticketId: TICKET_ID

            }),

            {

                statusCode: 403

            }

        );

        assert.equal(db.calls.length, 0);

    }

);


// ============================================================
// 3. VALIDATE MEMBER ID
// ============================================================

test(

    'rejects invalid member IDs',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.generateSuggestions({

                ...validContext,

                memberId: 'invalid',

                ticketId: TICKET_ID

            }),

            {

                statusCode: 403

            }

        );

    }

);


// ============================================================
// 4. VALIDATE ROLE
// ============================================================

test(

    'rejects unauthorized roles',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.generateSuggestions({

                ...validContext,

                role: 'developer',

                ticketId: TICKET_ID

            }),

            {

                statusCode: 403

            }

        );

    }

);


// ============================================================
// 5. VALIDATE TICKET ID
// ============================================================

test(

    'rejects invalid ticket IDs',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.generateSuggestions({

                ...validContext,

                ticketId: 'invalid'

            }),

            {

                statusCode: 400

            }

        );

    }

);


// ============================================================
// 6. REJECT CLOSED TICKETS
// ============================================================

test(

    'rejects suggestion generation for resolved tickets',

    async () => {

        const db = createMockDatabase({

            targetStatus: 'resolved'

        });

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.generateSuggestions({

                ...validContext,

                ticketId: TICKET_ID

            }),

            {

                statusCode: 409

            }

        );

        assert.ok(

            db.calls.some(call =>

                call.sql === 'ROLLBACK'

            )

        );

    }

);


// ============================================================
// 7. HANDLE NO HISTORICAL MATCHES
// ============================================================

test(

    'returns an empty suggestion list when no historical match exists',

    async () => {

        const db = createMockDatabase({

            historicalRows: []

        });

        const service =
            createTicketResolutionSuggestionService({ db });


        const result = await service.generateSuggestions({

            ...validContext,

            ticketId: TICKET_ID

        });


        assert.equal(result.success, true);

        assert.equal(result.total, 0);

        assert.deepEqual(result.suggestions, []);

    }

);


// ============================================================
// 8. VALIDATE TRANSACTION COMMIT
// ============================================================

test(

    'commits the transaction after successful generation',

    async () => {

        const db = createMockDatabase({

            historicalRows

        });

        const service =
            createTicketResolutionSuggestionService({ db });


        await service.generateSuggestions({

            ...validContext,

            ticketId: TICKET_ID

        });


        assert.ok(

            db.calls.some(call =>

                call.sql === 'BEGIN'

            )

        );

        assert.ok(

            db.calls.some(call =>

                call.sql === 'COMMIT'

            )

        );

    }

);


// ============================================================
// 9. RETRIEVAL FAILURE ROLLBACK
// ============================================================

test(

    'rolls back when historical resolution retrieval fails',

    async () => {

        const db = createMockDatabase({

            failHistoricalQuery: true

        });

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.generateSuggestions({

                ...validContext,

                ticketId: TICKET_ID

            }),

            /Historical retrieval failed/

        );


        assert.ok(

            db.calls.some(call =>

                call.sql === 'ROLLBACK'

            )

        );

    }

);


// ============================================================
// 10. VALIDATE ACCEPTANCE
// ============================================================

test(

    'accepts a pending resolution suggestion',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        const result = await service.reviewSuggestion({

            ...validContext,

            ticketId: TICKET_ID,

            suggestionId: SUGGESTION_ID,

            decision: 'accepted'

        });


        assert.equal(result.status, 'accepted');

    }

);


// ============================================================
// 11. VALIDATE REJECTION
// ============================================================

test(

    'rejects a pending resolution suggestion',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        const result = await service.reviewSuggestion({

            ...validContext,

            ticketId: TICKET_ID,

            suggestionId: SUGGESTION_ID,

            decision: 'rejected'

        });


        assert.equal(result.status, 'rejected');

    }

);


// ============================================================
// 12. INVALID DECISION
// ============================================================

test(

    'rejects invalid suggestion decisions',

    async () => {

        const db = createMockDatabase();

        const service =
            createTicketResolutionSuggestionService({ db });


        await assert.rejects(

            () => service.reviewSuggestion({

                ...validContext,

                ticketId: TICKET_ID,

                suggestionId: SUGGESTION_ID,

                decision: 'deleted'

            }),

            {

                statusCode: 400

            }

        );

    }

);