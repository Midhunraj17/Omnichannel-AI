import test from 'node:test';
import assert from 'node:assert/strict';

import { createKnowledgeRetrievalService } from './knowledge-retrieval.service.js';

const ORGANIZATION_ID = '11111111-1111-4111-8111-111111111111';
const KNOWLEDGE_BASE_ID = '22222222-2222-4222-8222-222222222222';
const EMBEDDING = Array(1024).fill(0.25);

const makeRow = (chunkId, category) => ({
    chunk_id: chunkId,
    document_id: `doc-${chunkId}`,
    file_name: `${category}.pdf`,
    chunk_index: 0,
    content: `Knowledge content for ${category}.`,
    metadata: { category, locale: 'en' },
    similarity: 0.9,
    semantic_similarity: 0.9,
    lexical_score: 0.7,
    semantic_rank: 1,
    lexical_rank: 1,
    hybrid_score: 0.9
});

const RERANK_RESPONSE = {
    success: true,
    results: [{
        ...makeRow('billing-1', 'billing'),
        rerank_score: 0.95,
        rerank_rank: 1
    }],
    sources: [{
        chunk_id: 'billing-1',
        document_id: 'doc-billing-1',
        file_name: 'billing.pdf',
        rerank_score: 0.95,
        source_number: 1
    }],
    context: '[RETRIEVED KNOWLEDGE CONTEXT]',
    context_character_count: 31,
    context_document_count: 1,
    context_truncated: false
};

const createHarness = ({
    retrievalConfig = {},
    rows = [makeRow('billing-1', 'billing'), makeRow('shipping-1', 'shipping')],
    variants = null
} = {}) => {
    const dbCalls = [];
    const fetchCalls = [];
    const database = {
        async query(sql, params) {
            dbCalls.push({ sql, params });
            if (sql.includes('retrieval_config')) {
                return {
                    rowCount: 1,
                    rows: [{ id: KNOWLEDGE_BASE_ID, retrieval_config: retrievalConfig }]
                };
            }
            if (sql.includes('search_knowledge_chunks_hybrid')) {
                return { rowCount: rows.length, rows };
            }
            throw new Error('Unexpected database query');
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
                        normalized_query: 'Where is my order?',
                        embedding: EMBEDDING,
                        ...(variants ? {
                            query_expansion: { version: '1.0.0', variant_count: variants.length },
                            query_variants: variants
                        } : {})
                    };
                }
            };
        }
        if (url.includes('rerank-context')) {
            return { ok: true, async json() { return RERANK_RESPONSE; } };
        }
        throw new Error('Unexpected AI service endpoint');
    };

    return { database, fetchImpl, dbCalls, fetchCalls };
};

const validInput = overrides => ({
    organizationId: ORGANIZATION_ID,
    knowledgeBaseId: KNOWLEDGE_BASE_ID,
    query: 'Where is my order?',
    ...overrides
});

test('applies configured metadata filters before reranking', async () => {
    const harness = createHarness({
        retrievalConfig: {
            metadata_filters: [{ field: 'category', operator: 'eq', value: 'billing' }]
        }
    });
    const service = createKnowledgeRetrievalService({
        database: harness.database,
        fetchImpl: harness.fetchImpl
    });

    const result = await service.searchKnowledgeBase(validInput());
    const rerankCall = harness.fetchCalls.find(call => call.url.includes('rerank-context'));
    const payload = JSON.parse(rerankCall.options.body);

    assert.deepEqual(payload.documents.map(item => item.chunk_id), ['billing-1']);
    assert.equal(result.metadata_filtering.enabled, true);
    assert.equal(result.metadata_filtering.filter_count, 1);
    assert.equal(result.metadata_filtering.raw_candidate_count, 2);
    assert.equal(result.metadata_filtering.matched_candidate_count, 1);
    assert.equal(result.metadata_filtering.filtered_candidate_count, 1);
});

test('combines knowledge-base filters and request-specific metadata filters', async () => {
    const harness = createHarness({
        retrievalConfig: {
            metadata_filters: [{ field: 'category', operator: 'eq', value: 'billing' }]
        }
    });
    const service = createKnowledgeRetrievalService({
        database: harness.database,
        fetchImpl: harness.fetchImpl
    });

    const result = await service.searchKnowledgeBase(validInput({
        metadataFilters: [{ field: 'locale', operator: 'eq', value: 'en' }]
    }));

    assert.equal(result.metadata_filtering.filter_count, 2);
    assert.equal(result.metadata_filtering.source, 'knowledge_base_config_and_request');
    assert.equal(result.result_count, 1);
});

test('uses a larger candidate window when metadata filters are active', async () => {
    const harness = createHarness({
        retrievalConfig: {
            metadata_filters: [{ field: 'category', operator: 'eq', value: 'billing' }]
        }
    });
    const service = createKnowledgeRetrievalService({
        database: harness.database,
        fetchImpl: harness.fetchImpl
    });

    await service.searchKnowledgeBase(validInput({ topK: 8 }));
    const hybridCall = harness.dbCalls.find(call => call.sql.includes('search_knowledge_chunks_hybrid'));
    assert.equal(hybridCall.params[5], 96);
    assert.equal(hybridCall.params[7], 96);
});

test('does not change the existing candidate window when no metadata filters are configured', async () => {
    const harness = createHarness();
    const service = createKnowledgeRetrievalService({
        database: harness.database,
        fetchImpl: harness.fetchImpl
    });

    await service.searchKnowledgeBase(validInput({ topK: 8 }));
    const hybridCall = harness.dbCalls.find(call => call.sql.includes('search_knowledge_chunks_hybrid'));
    assert.equal(hybridCall.params[5], 20);
    assert.equal(hybridCall.params[7], 20);
});

test('returns an empty retrieval result when every candidate is filtered out', async () => {
    const harness = createHarness({
        retrievalConfig: {
            metadata_filters: [{ field: 'category', operator: 'eq', value: 'nonexistent' }]
        }
    });
    const service = createKnowledgeRetrievalService({
        database: harness.database,
        fetchImpl: harness.fetchImpl
    });

    const result = await service.searchKnowledgeBase(validInput());
    assert.equal(result.candidate_count, 0);
    assert.equal(result.result_count, 0);
    assert.equal(result.context, '');
    assert.equal(result.metadata_filtering.matched_candidate_count, 0);
    assert.equal(harness.fetchCalls.filter(call => call.url.includes('rerank-context')).length, 0);
});

test('rejects invalid metadata filters before calling the retrieval query', async () => {
    const harness = createHarness({
        retrievalConfig: {
            metadata_filters: [{ field: 'category', operator: 'unsupported', value: 'billing' }]
        }
    });
    const service = createKnowledgeRetrievalService({
        database: harness.database,
        fetchImpl: harness.fetchImpl
    });

    await assert.rejects(
        service.searchKnowledgeBase(validInput()),
        error => error.statusCode === 400
    );
    assert.equal(harness.dbCalls.filter(call => call.sql.includes('search_knowledge_chunks_hybrid')).length, 0);
});
