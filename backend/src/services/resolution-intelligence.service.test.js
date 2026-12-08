import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createResolutionIntelligenceService
} from './resolution-intelligence.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';


const createMockDb = (responses = []) => {

    const calls = [];

    return {

        calls,

        async query(sql, params) {

            calls.push({
                sql,
                params
            });

            const response = responses.shift();

            if (response instanceof Error) {

                throw response;

            }

            return response ?? {
                rows: [],
                rowCount: 0
            };

        }

    };

};


// ============================================================
// CONTEXT VALIDATION
// ============================================================

test(

    'rejects invalid organization ID',

    async () => {

        const db = createMockDb();

        const service =
            createResolutionIntelligenceService({ db });


        await assert.rejects(

            () => service.getPerformanceSummary({

                organizationId: 'invalid',

                role: 'owner'

            }),

            error => error.statusCode === 400

        );

        assert.equal(db.calls.length, 0);

    }

);


test(

    'rejects unauthorized support agents',

    async () => {

        const db = createMockDb();

        const service =
            createResolutionIntelligenceService({ db });


        await assert.rejects(

            () => service.getPerformanceSummary({

                organizationId: ORGANIZATION_ID,

                role: 'support_agent'

            }),

            error => error.statusCode === 403

        );

        assert.equal(db.calls.length, 0);

    }

);


// ============================================================
// PERFORMANCE ANALYTICS
// ============================================================

test(

    'returns organization ticket performance',

    async () => {

        const db = createMockDb([{

            rows: [{

                total_tickets: 100,

                open_tickets: 30,

                resolved_tickets: 70,

                closed_tickets: 20,

                currently_resolved_tickets: 50,

                unresolved_tickets: 30

            }]

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getPerformanceSummary({

            organizationId: ORGANIZATION_ID,

            role: 'owner'

        });


        assert.equal(result.totalTickets, 100);

        assert.equal(result.resolvedTickets, 70);

        assert.equal(result.unresolvedTickets, 30);

        assert.equal(result.resolutionRate, 0.7);

    }

);


// ============================================================
// FEEDBACK ANALYTICS
// ============================================================

test(

    'calculates feedback performance rates',

    async () => {

        const db = createMockDb([{

            rows: [{

                total_feedback: 20,

                rating_count: 10,

                average_rating: '4.20',

                positive_feedback: 8,

                negative_feedback: 1,

                suggestion_feedback_count: 10,

                accepted_suggestions: 7,

                resolution_feedback_count: 10,

                successful_resolutions: 8

            }]

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getFeedbackAnalytics({

            organizationId: ORGANIZATION_ID,

            role: 'admin'

        });


        assert.equal(result.totalFeedback, 20);

        assert.equal(result.averageRating, 4.2);

        assert.equal(result.positiveFeedbackRate, 0.8);

        assert.equal(result.suggestionAcceptanceRate, 0.7);

        assert.equal(result.resolutionSuccessRate, 0.8);

    }

);


// ============================================================
// SUGGESTION ANALYTICS
// ============================================================

test(

    'calculates suggestion acceptance rate',

    async () => {

        const db = createMockDb([{

            rows: [{

                total_suggestions: 20,

                accepted: 12,

                rejected: 4,

                pending: 4,

                average_confidence: '0.7500',

                accepted_average_confidence: '0.8200'

            }]

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getSuggestionAnalytics({

            organizationId: ORGANIZATION_ID,

            role: 'owner'

        });


        assert.equal(result.totalSuggestions, 20);

        assert.equal(result.accepted, 12);

        assert.equal(result.rejected, 4);

        assert.equal(result.pending, 4);

        assert.equal(result.acceptanceRate, 0.75);

        assert.equal(result.averageConfidence, 0.75);

    }

);


// ============================================================
// CLUSTER ANALYTICS
// ============================================================

test(

    'returns cluster-level resolution analytics',

    async () => {

        const db = createMockDb([{

            rows: [{

                cluster_id: '22222222-2222-4222-8222-222222222222',

                cluster_label: 'Payment failure',

                category: 'billing',

                subcategory: 'payment',

                ticket_count: 10,

                open_ticket_count: 2,

                resolved_ticket_count: 8,

                average_classification_confidence: '0.9000',

                feedback_count: 5,

                average_rating: '4.00',

                successful_resolutions: 4,

                resolution_samples: 5

            }]

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getClusterAnalytics({

            organizationId: ORGANIZATION_ID,

            role: 'admin'

        });


        assert.equal(result.length, 1);

        assert.equal(result[0].label, 'Payment failure');

        assert.equal(result[0].ticketCount, 10);

        assert.equal(result[0].resolutionSuccessRate, 0.8);

    }

);


// ============================================================
// KNOWLEDGE GAP ANALYTICS
// ============================================================

test(

    'returns knowledge gap impact metrics',

    async () => {

        const db = createMockDb([{

            rows: [{

                total_gaps: 10,

                open_gaps: 5,

                acknowledged_gaps: 2,

                resolved_gaps: 2,

                ignored_gaps: 1,

                critical_gaps: 2,

                high_gaps: 3,

                affected_tickets: 40,

                average_gap_feedback_rating: '2.50'

            }]

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getKnowledgeGapAnalytics({

            organizationId: ORGANIZATION_ID,

            role: 'owner'

        });


        assert.equal(result.totalGaps, 10);

        assert.equal(result.openGaps, 5);

        assert.equal(result.criticalGaps, 2);

        assert.equal(result.affectedTickets, 40);

        assert.equal(result.averageFeedbackRating, 2.5);

    }

);


// ============================================================
// TREND ANALYTICS
// ============================================================

test(

    'returns daily trends for the requested period',

    async () => {

        const db = createMockDb([{

            rows: [{

                report_date: '2026-12-08',

                feedback_count: 5,

                average_rating: '4.20',

                successful_resolutions: 4,

                resolution_samples: 5,

                accepted_suggestions: 3,

                rejected_suggestions: 1

            }]

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getResolutionTrends({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            days: 7

        });


        assert.equal(result.periodDays, 7);

        assert.equal(result.trends.length, 1);

        assert.equal(result.trends[0].feedbackCount, 5);

        assert.equal(result.trends[0].averageRating, 4.2);

        assert.equal(

            db.calls[0].params[1],

            7

        );

    }

);


test(

    'defaults unsupported trend periods to 30 days',

    async () => {

        const db = createMockDb([{

            rows: []

        }]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getResolutionTrends({

            organizationId: ORGANIZATION_ID,

            role: 'admin',

            days: 365

        });


        assert.equal(result.periodDays, 30);

        assert.equal(db.calls[0].params[1], 30);

    }

);


// ============================================================
// COMBINED INTELLIGENCE REPORT
// ============================================================

test(

    'builds the complete resolution intelligence report',

    async () => {

        const db = createMockDb([

            {
                rows: [{
                    total_tickets: 10,
                    open_tickets: 2,
                    resolved_tickets: 8,
                    closed_tickets: 2,
                    currently_resolved_tickets: 6,
                    unresolved_tickets: 2
                }]
            },

            {
                rows: [{
                    total_feedback: 5,
                    rating_count: 5,
                    average_rating: '4.00',
                    positive_feedback: 4,
                    negative_feedback: 0,
                    suggestion_feedback_count: 2,
                    accepted_suggestions: 1,
                    resolution_feedback_count: 5,
                    successful_resolutions: 4
                }]
            },

            {
                rows: [{
                    total_suggestions: 5,
                    accepted: 3,
                    rejected: 1,
                    pending: 1,
                    average_confidence: '0.8000',
                    accepted_average_confidence: '0.8500'
                }]
            },

            {
                rows: []
            },

            {
                rows: [{
                    total_gaps: 2,
                    open_gaps: 1,
                    acknowledged_gaps: 0,
                    resolved_gaps: 1,
                    ignored_gaps: 0,
                    critical_gaps: 0,
                    high_gaps: 1,
                    affected_tickets: 4,
                    average_gap_feedback_rating: '3.00'
                }]
            },

            {
                rows: []
            }

        ]);


        const service =
            createResolutionIntelligenceService({ db });


        const result = await service.getResolutionIntelligence({

            organizationId: ORGANIZATION_ID,

            role: 'owner',

            days: 30

        });


        assert.equal(result.organizationId, ORGANIZATION_ID);

        assert.equal(result.periodDays, 30);

        assert.equal(result.overview.performance.totalTickets, 10);

        assert.equal(result.overview.feedback.totalFeedback, 5);

        assert.equal(result.overview.suggestions.totalSuggestions, 5);

        assert.equal(result.overview.knowledgeGaps.totalGaps, 2);

        assert.ok(Array.isArray(result.clusterPerformance));

        assert.ok(Array.isArray(result.trends));

        assert.equal(db.calls.length, 6);

    }

);


// ============================================================
// DATABASE ERROR HANDLING
// ============================================================

test(

    'propagates database failures',

    async () => {

        const db = createMockDb([

            new Error('Database unavailable')

        ]);


        const service =
            createResolutionIntelligenceService({ db });


        await assert.rejects(

            () => service.getPerformanceSummary({

                organizationId: ORGANIZATION_ID,

                role: 'owner'

            }),

            /Database unavailable/

        );

    }

);