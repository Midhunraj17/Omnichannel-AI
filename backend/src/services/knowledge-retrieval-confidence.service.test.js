import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createKnowledgeRetrievalService
} from './knowledge-retrieval.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const KNOWLEDGE_BASE_ID =
    '22222222-2222-4222-8222-222222222222';

const EMBEDDING = Array(1024).fill(0.25);

const ORIGINAL_QUERY = "I can't access my account!";

const NORMALIZED_QUERY =
    'I cannot access my account!';


const HYBRID_ROWS = [
    {
        chunk_id: 'chunk-1',
        document_id: 'doc-1',
        file_name: 'account-help.pdf',
        chunk_index: 0,
        content: 'Account recovery instructions.',
        metadata: {},
        similarity: 0.91,
        semantic_similarity: 0.91,
        lexical_score: 0.75,
        semantic_rank: 1,
        lexical_rank: 1,
        hybrid_score: 0.02
    }
];


const VALID_CONFIDENCE = {
    status: 'matched',
    confidence_level: 'high',
    relevance_band: 'high',
    top_relevance_score: 0.95,
    runner_up_relevance_score: null,
    score_margin: null,
    candidate_count: 1,
    accepted_result_count: 1,
    strong_match: true,
    calibration_version: '1.0.0',
    interpretation:
        'Confidence is a heuristic assessment, not a statistically calibrated probability.'
};


const RERANKING_RESPONSE = {
    success: true,
    query: NORMALIZED_QUERY,
    reranking_model: 'rerank-v5.0-fast',
    candidate_count: 1,
    result_count: 1,
    results: [
        {
            ...HYBRID_ROWS[0],
            rerank_score: 0.95,
            rerank_rank: 1,
            relevance_band: 'high'
        }
    ],
    context: 'Account recovery instructions.',
    context_character_count: 34,
    context_document_count: 1,
    sources: [
        {
            chunk_id: 'chunk-1',
            document_id: 'doc-1',
            file_name: 'account-help.pdf',
            rerank_score: 0.95,
            source_number: 1
        }
    ],
    context_truncated: false,
    confidence: VALID_CONFIDENCE
};


const createDependencies = ({
    hybridRows = HYBRID_ROWS,
    rerankingResponse = RERANKING_RESPONSE,
    includeQueryVariants = false
} = {}) => {

    const databaseCalls = [];
    const fetchCalls = [];

    const database = {
        async query(sql, params) {

            databaseCalls.push({
                sql,
                params
            });

            if (sql.includes('retrieval_config')) {
                return {
                    rowCount: 1,
                    rows: [
                        {
                            id: KNOWLEDGE_BASE_ID,
                            retrieval_config: {}
                        }
                    ]
                };
            }

            if (
                sql.includes(
                    'search_knowledge_chunks_hybrid'
                )
            ) {
                return {
                    rowCount: hybridRows.length,
                    rows: hybridRows
                };
            }

            throw new Error(
                'Unexpected database query.'
            );
        }
    };


    const fetchImpl = async (url, options) => {

        fetchCalls.push({
            url,
            options
        });

        if (url.includes('embed-query')) {

            const response = {
                success: true,
                model: 'embed-v5.0-pro',
                dimension: EMBEDDING.length,
                original_query: ORIGINAL_QUERY,
                normalized_query: NORMALIZED_QUERY,
                preprocessing: null,
                embedding: EMBEDDING
            };

            if (includeQueryVariants) {
                response.query_variants = [
                    {
                        query: NORMALIZED_QUERY,
                        variant_type: 'primary',
                        embedding: EMBEDDING
                    }
                ];
            }

            return {
                ok: true,
                async json() {
                    return response;
                }
            };
        }

        if (url.includes('rerank-context')) {
            return {
                ok: true,
                async json() {
                    return rerankingResponse;
                }
            };
        }

        throw new Error(
            'Unexpected AI service endpoint.'
        );
    };

    return {
        database,
        fetchImpl,
        databaseCalls,
        fetchCalls
    };
};


const validInput = () => ({
    organizationId: ORGANIZATION_ID,
    knowledgeBaseId: KNOWLEDGE_BASE_ID,
    query: ORIGINAL_QUERY
});


const createService = dependencies =>
    createKnowledgeRetrievalService({
        database: dependencies.database,
        fetchImpl: dependencies.fetchImpl
    });


test(
    'returns retrieval confidence from the AI service',
    async () => {

        const dependencies = createDependencies();

        const service = createService(dependencies);

        const result =
            await service.searchKnowledgeBase(
                validInput()
            );

        assert.equal(
            result.retrieval_confidence.confidence_level,
            'high'
        );

        assert.equal(
            result.retrieval_confidence.top_relevance_score,
            0.95
        );

        assert.equal(
            result.retrieval_confidence.status,
            'matched'
        );
    }
);


test(
    'rejects malformed confidence summaries',
    async () => {

        const dependencies = createDependencies({
            rerankingResponse: {
                ...RERANKING_RESPONSE,
                confidence: {
                    ...VALID_CONFIDENCE,
                    confidence_level: 'unknown'
                }
            }
        });

        const service = createService(dependencies);

        await assert.rejects(
            service.searchKnowledgeBase(
                validInput()
            ),
            error =>
                error.statusCode === 502
        );
    }
);


test(
    'rejects inconsistent no-match confidence summaries',
    async () => {

        const dependencies = createDependencies({
            rerankingResponse: {
                ...RERANKING_RESPONSE,
                confidence: {
                    ...VALID_CONFIDENCE,
                    status: 'no_match',
                    confidence_level: 'high'
                }
            }
        });

        const service = createService(dependencies);

        await assert.rejects(
            service.searchKnowledgeBase(
                validInput()
            ),
            error =>
                error.statusCode === 502
        );
    }
);


test(
    'supports legacy AI responses without confidence',
    async () => {

        const legacyResponse = {
            ...RERANKING_RESPONSE
        };

        delete legacyResponse.confidence;

        const dependencies = createDependencies({
            rerankingResponse: legacyResponse
        });

        const service = createService(dependencies);

        const result =
            await service.searchKnowledgeBase(
                validInput()
            );

        assert.equal(
            result.retrieval_confidence.confidence_level,
            'high'
        );

        assert.equal(
            result.retrieval_confidence.calibration_version,
            'legacy-fallback'
        );
    }
);


test(
    'returns no-match confidence when hybrid retrieval finds no candidates',
    async () => {

        const dependencies = createDependencies({
            hybridRows: []
        });

        const service = createService(dependencies);

        const result =
            await service.searchKnowledgeBase(
                validInput()
            );

        assert.equal(
            result.retrieval_confidence.status,
            'no_match'
        );

        assert.equal(
            result.retrieval_confidence.confidence_level,
            'none'
        );

        assert.equal(
            result.result_count,
            0
        );
    }
);
