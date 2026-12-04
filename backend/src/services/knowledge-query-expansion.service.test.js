import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createKnowledgeRetrievalService
} from './knowledge-retrieval.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const KNOWLEDGE_BASE_ID =
    '22222222-2222-4222-8222-222222222222';

const EMBEDDING_PRIMARY = Array(1024).fill(0.1);
const EMBEDDING_KEYWORD = Array(1024).fill(0.2);
const EMBEDDING_SYNONYM = Array(1024).fill(0.3);

const makeRow = (chunkId, content, semanticRank = 1) => ({
    chunk_id: chunkId,
    document_id: `doc-${chunkId}`,
    file_name: 'support-guide.pdf',
    chunk_index: 0,
    content,
    metadata: {},
    similarity: 0.9,
    semantic_similarity: 0.9,
    lexical_score: 0.7,
    semantic_rank: semanticRank,
    lexical_rank: semanticRank,
    hybrid_score: 1 / (60 + semanticRank)
});

const VARIANTS = [
    {
        query: 'Where is my refund?',
        variant_type: 'primary',
        embedding: EMBEDDING_PRIMARY
    },
    {
        query: 'refund',
        variant_type: 'keyword',
        embedding: EMBEDDING_KEYWORD
    },
    {
        query: 'Where is my refund? (reimbursement money back)',
        variant_type: 'synonym',
        embedding: EMBEDDING_SYNONYM
    }
];

const RERANKING_RESPONSE = {
    success: true,
    query: 'Where is my refund?',
    reranking_model: 'rerank-v5.0-fast',
    candidate_count: 2,
    result_count: 2,
    results: [
        {
            ...makeRow('chunk-a', 'Refunds are processed within five days.'),
            rerank_score: 0.96,
            rerank_rank: 1
        },
        {
            ...makeRow('chunk-b', 'Refund eligibility depends on the plan.'),
            rerank_score: 0.91,
            rerank_rank: 2
        }
    ],
    context: '[RETRIEVED KNOWLEDGE CONTEXT]\\nRefund information',
    context_character_count: 50,
    context_document_count: 2,
    sources: [],
    context_truncated: false
};

const createDependencies = ({
    variants = VARIANTS,
    rowsByQuery = null,
    legacyEmbeddingOnly = false,
    rerankingResponse = RERANKING_RESPONSE
} = {}) => {
    const databaseCalls = [];
    const fetchCalls = [];

    const database = {
        async query(sql, params) {
            databaseCalls.push({ sql, params });

            if (sql.includes('retrieval_config')) {
                return {
                    rowCount: 1,
                    rows: [{
                        id: KNOWLEDGE_BASE_ID,
                        retrieval_config: {}
                    }]
                };
            }

            if (sql.includes('search_knowledge_chunks_hybrid')) {
                const queryText = params[4];
                const rows = rowsByQuery?.[queryText]
                    ?? [
                        makeRow('chunk-a', 'Refunds are processed within five days.'),
                        makeRow('chunk-b', 'Refund eligibility depends on the plan.', 2)
                    ];

                return { rowCount: rows.length, rows };
            }

            throw new Error('Unexpected database query.');
        }
    };

    const fetchImpl = async (url, options) => {
        fetchCalls.push({ url, options });

        if (url.includes('embed-query')) {
            return {
                ok: true,
                async json() {
                    return {
                        success: true,
                        model: 'embed-v5.0-pro',
                        dimension: 1024,
                        normalized_query: 'Where is my refund?',
                        original_query: 'Where is my refund?',
                        embedding: EMBEDDING_PRIMARY,
                        ...(legacyEmbeddingOnly ? {} : {
                            query_expansion: {
                                version: '1.0.0',
                                variant_count: variants.length
                            },
                            query_variants: variants
                        })
                    };
                }
            };
        }

        if (url.includes('rerank-context')) {
            return {
                ok: true,
                async json() { return rerankingResponse; }
            };
        }

        throw new Error('Unexpected AI service endpoint.');
    };

    return { database, fetchImpl, databaseCalls, fetchCalls };
};

const validInput = () => ({
    organizationId: ORGANIZATION_ID,
    knowledgeBaseId: KNOWLEDGE_BASE_ID,
    query: 'Where is my refund?',
    topK: 8,
    scoreThreshold: 0.15,
    minRerankScore: 0
});

test('runs hybrid retrieval for every expanded query variant', async () => {
    const dependencies = createDependencies();
    const service = createKnowledgeRetrievalService({
        database: dependencies.database,
        fetchImpl: dependencies.fetchImpl
    });

    const result = await service.searchKnowledgeBase(validInput());

    const hybridCalls = dependencies.databaseCalls.filter(
        call => call.sql.includes('search_knowledge_chunks_hybrid')
    );

    assert.equal(hybridCalls.length, 3);
    assert.deepEqual(
        hybridCalls.map(call => call.params[4]),
        VARIANTS.map(variant => variant.query)
    );
    assert.equal(result.query_expansion.variant_count, 3);
    assert.equal(result.query_expansion.variants[0].variant_type, 'primary');
});

test('fuses duplicate chunks across variants using reciprocal rank fusion', async () => {
    const dependencies = createDependencies({
        rowsByQuery: {
            'Where is my refund?': [
                makeRow('chunk-a', 'A', 1),
                makeRow('chunk-b', 'B', 2)
            ],
            'refund': [
                makeRow('chunk-b', 'B', 1),
                makeRow('chunk-c', 'C', 2)
            ],
            'Where is my refund? (reimbursement money back)': [
                makeRow('chunk-a', 'A', 1),
                makeRow('chunk-c', 'C', 2)
            ]
        }
    });

    const service = createKnowledgeRetrievalService({
        database: dependencies.database,
        fetchImpl: dependencies.fetchImpl
    });

    await service.searchKnowledgeBase(validInput());

    const rerankCall = dependencies.fetchCalls.find(
        call => call.url.includes('rerank-context')
    );
    const payload = JSON.parse(rerankCall.options.body);
    const ids = payload.documents.map(document => document.chunk_id);

    assert.deepEqual(ids, ['chunk-a', 'chunk-b', 'chunk-c']);
    assert.equal(new Set(ids).size, 3);
    assert.ok(payload.documents[0].hybrid_score > payload.documents[1].hybrid_score);
});

test('caps candidate documents sent to reranking at twenty', async () => {
    const rowsByQuery = Object.fromEntries(
        VARIANTS.map((variant, variantIndex) => [
            variant.query,
            Array.from({ length: 20 }, (_, index) =>
                makeRow(
                    `variant-${variantIndex}-chunk-${index}`,
                    `Candidate ${variantIndex}-${index}`,
                    index + 1
                )
            )
        ])
    );
    const dependencies = createDependencies({ rowsByQuery });
    const service = createKnowledgeRetrievalService({
        database: dependencies.database,
        fetchImpl: dependencies.fetchImpl
    });

    await service.searchKnowledgeBase(validInput());

    const rerankCall = dependencies.fetchCalls.find(
        call => call.url.includes('rerank-context')
    );
    assert.equal(JSON.parse(rerankCall.options.body).documents.length, 20);
});

test('supports legacy AI embedding responses without query_variants', async () => {
    const dependencies = createDependencies({ legacyEmbeddingOnly: true });
    const service = createKnowledgeRetrievalService({
        database: dependencies.database,
        fetchImpl: dependencies.fetchImpl
    });

    const result = await service.searchKnowledgeBase(validInput());

    const hybridCalls = dependencies.databaseCalls.filter(
        call => call.sql.includes('search_knowledge_chunks_hybrid')
    );

    assert.equal(hybridCalls.length, 1);
    assert.equal(result.query_expansion.variant_count, 1);
    assert.equal(result.query_expansion.version, 'legacy');
});

test('rejects malformed query variant embeddings from the AI service', async () => {
    const malformed = [{
        query: 'refund',
        variant_type: 'primary',
        embedding: [0.1, 0.2]
    }];
    const dependencies = createDependencies({ variants: malformed });
    const service = createKnowledgeRetrievalService({
        database: dependencies.database,
        fetchImpl: dependencies.fetchImpl
    });

    await assert.rejects(
        service.searchKnowledgeBase(validInput()),
        error => error.statusCode === 502
    );
});
