import { pool } from '../config/database.js';
import { env } from '../config/env.js';


const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMBEDDING_MODEL =
    process.env.COHERE_EMBED_MODEL || 'embed-v5.0-pro';

const EMBEDDING_DIMENSION =
    Number(process.env.COHERE_EMBED_DIMENSION || 1024);

const DEFAULT_TOP_K = 8;
const DEFAULT_SCORE_THRESHOLD = 0.15;
const MAX_HYBRID_CANDIDATES = 20;
const DEFAULT_MIN_RERANK_SCORE = 0.0;
const DEFAULT_MAX_CONTEXT_CHARACTERS = 8000;
const RRF_K = 60;
const MAX_QUERY_VARIANTS = 3;


const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};


const validateUUID = (value, label) => {
    if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
        throw createError(`Invalid ${label}.`);
    }
};


const callAIService = async (endpoint, payload, fetchImpl) => {
    let response;

    try {
        response = await fetchImpl(
            `${env.aiServiceUrl}${endpoint}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${env.aiServiceApiKey}`
                },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(45000)
            }
        );
    } catch {
        throw createError(
            'AI service is temporarily unavailable.',
            502
        );
    }

    if (!response.ok) {
        throw createError(
            `AI service request failed (${response.status}).`,
            502
        );
    }

    try {
        return await response.json();
    } catch {
        throw createError(
            'AI service returned an invalid response.',
            502
        );
    }
};


const isValidEmbedding = embedding =>
    Array.isArray(embedding)
    && embedding.length === EMBEDDING_DIMENSION
    && embedding.every(
        value => typeof value === 'number' && Number.isFinite(value)
    );


const generateQueryEmbeddings = async (query, fetchImpl) => {
    const result = await callAIService(
        '/api/v1/knowledge/embed-query',
        { query },
        fetchImpl
    );

    if (
        !result.success
        || !isValidEmbedding(result.embedding)
        || result.model !== EMBEDDING_MODEL
    ) {
        throw createError(
            'Invalid query embedding returned by AI service.',
            502
        );
    }

    const normalizedQuery =
        typeof result.normalized_query === 'string'
        && result.normalized_query.trim()
            ? result.normalized_query.trim()
            : query.trim();

    if (!normalizedQuery || normalizedQuery.length > 5000) {
        throw createError(
            'AI service returned an invalid normalized query.',
            502
        );
    }

    let variants = [{
        query: normalizedQuery,
        variant_type: 'primary',
        embedding: result.embedding
    }];

    if (Array.isArray(result.query_variants)) {
        if (
            result.query_variants.length < 1
            || result.query_variants.length > MAX_QUERY_VARIANTS
        ) {
            throw createError(
                'AI service returned an invalid number of query variants.',
                502
            );
        }

        variants = result.query_variants.map((variant, index) => {
            if (
                !variant
                || typeof variant.query !== 'string'
                || !variant.query.trim()
                || variant.query.length > 5000
                || !isValidEmbedding(variant.embedding)
                || typeof variant.variant_type !== 'string'
            ) {
                throw createError(
                    `AI service returned an invalid query variant at index ${index}.`,
                    502
                );
            }

            return {
                query: variant.query.trim(),
                variant_type: variant.variant_type,
                embedding: variant.embedding
            };
        });

        if (
            variants[0].variant_type !== 'primary'
            || variants[0].query !== normalizedQuery
            || variants[0].embedding.some(
                (value, index) => value !== result.embedding[index]
            )
        ) {
            throw createError(
                'AI service returned an inconsistent primary query variant.',
                502
            );
        }
    }

    return {
        normalizedQuery,
        preprocessing: result.preprocessing || null,
        expansion: result.query_expansion || {
            version: 'legacy',
            variant_count: 1
        },
        variants
    };
};


const validateRerankingResponse = (response, topK) => {
    if (
        !response
        || response.success !== true
        || !Array.isArray(response.results)
        || !Array.isArray(response.sources)
        || typeof response.context !== 'string'
        || response.context.length > DEFAULT_MAX_CONTEXT_CHARACTERS
    ) {
        throw createError(
            'Invalid reranking response returned by AI service.',
            502
        );
    }

    if (response.results.length > topK) {
        throw createError(
            'AI service returned too many reranked documents.',
            502
        );
    }

    if (
        !Number.isInteger(response.context_document_count)
        || response.context_document_count < 0
        || response.context_document_count > topK
    ) {
        throw createError(
            'Invalid context document count.',
            502
        );
    }

    return response;
};


const retrieveVariantCandidates = async ({
    database,
    organizationId,
    knowledgeBaseId,
    variant,
    candidateCount,
    scoreThreshold
}) => {
    const vectorLiteral = `[${variant.embedding.join(',')}]`;

    const result = await database.query(
        `
            SELECT
                chunk_id,
                document_id,
                file_name,
                chunk_index,
                content,
                metadata,
                similarity,
                semantic_similarity,
                lexical_score,
                semantic_rank,
                lexical_rank,
                hybrid_score
            FROM public.search_knowledge_chunks_hybrid(
                $1::uuid,
                $2::uuid,
                $3::extensions.vector,
                $4::text,
                $5::text,
                $6::integer,
                $7::double precision,
                $8::integer
            )
        `,
        [
            organizationId,
            knowledgeBaseId,
            vectorLiteral,
            EMBEDDING_MODEL,
            variant.query,
            candidateCount,
            scoreThreshold,
            candidateCount
        ]
    );

    return result.rows;
};


const fuseCandidatesWithRRF = (variantRows, maxCandidates) => {
    const fused = new Map();

    for (const rows of variantRows) {
        const seenInVariant = new Set();

        rows.forEach((row, index) => {
            if (
                !row
                || typeof row.chunk_id !== 'string'
                || !row.chunk_id
                || seenInVariant.has(row.chunk_id)
            ) {
                return;
            }

            seenInVariant.add(row.chunk_id);

            const rank = index + 1;
            const current = fused.get(row.chunk_id);

            if (!current) {
                fused.set(row.chunk_id, {
                    ...row,
                    hybrid_score: 1 / (RRF_K + rank),
                    semantic_similarity:
                        Number.isFinite(row.semantic_similarity)
                            ? row.semantic_similarity
                            : null,
                    lexical_score:
                        Number.isFinite(row.lexical_score)
                            ? row.lexical_score
                            : null
                });
                return;
            }

            current.hybrid_score += 1 / (RRF_K + rank);

            if (
                Number.isFinite(row.semantic_similarity)
                && (
                    !Number.isFinite(current.semantic_similarity)
                    || row.semantic_similarity > current.semantic_similarity
                )
            ) {
                current.semantic_similarity = row.semantic_similarity;
            }

            if (
                Number.isFinite(row.lexical_score)
                && (
                    !Number.isFinite(current.lexical_score)
                    || row.lexical_score > current.lexical_score
                )
            ) {
                current.lexical_score = row.lexical_score;
            }

            if (
                Number.isInteger(row.semantic_rank)
                && (
                    !Number.isInteger(current.semantic_rank)
                    || row.semantic_rank < current.semantic_rank
                )
            ) {
                current.semantic_rank = row.semantic_rank;
            }

            if (
                Number.isInteger(row.lexical_rank)
                && (
                    !Number.isInteger(current.lexical_rank)
                    || row.lexical_rank < current.lexical_rank
                )
            ) {
                current.lexical_rank = row.lexical_rank;
            }
        });
    }

    return [...fused.values()]
        .sort((a, b) => b.hybrid_score - a.hybrid_score)
        .slice(0, maxCandidates);
};


export const createKnowledgeRetrievalService = ({
    database = pool,
    fetchImpl = fetch
} = {}) => {
    const searchKnowledgeBase = async ({
        organizationId,
        knowledgeBaseId,
        query,
        topK = DEFAULT_TOP_K,
        scoreThreshold = DEFAULT_SCORE_THRESHOLD,
        minRerankScore = DEFAULT_MIN_RERANK_SCORE
    }) => {
        validateUUID(organizationId, 'organization ID');
        validateUUID(knowledgeBaseId, 'knowledge base ID');

        if (
            typeof query !== 'string'
            || !query.trim()
            || query.length > 5000
        ) {
            throw createError(
                'Query must contain 1–5000 characters.'
            );
        }

        const originalQuery = query.trim();

        if (
            !Number.isInteger(topK)
            || topK < 1
            || topK > 8
        ) {
            throw createError(
                'top_k must be between 1 and 8.'
            );
        }

        if (
            typeof scoreThreshold !== 'number'
            || !Number.isFinite(scoreThreshold)
            || scoreThreshold < 0
            || scoreThreshold > 1
        ) {
            throw createError(
                'score_threshold must be between 0 and 1.'
            );
        }

        if (
            typeof minRerankScore !== 'number'
            || !Number.isFinite(minRerankScore)
            || minRerankScore < 0
            || minRerankScore > 1
        ) {
            throw createError(
                'min_rerank_score must be between 0 and 1.'
            );
        }

        const knowledgeBaseResult = await database.query(
            `
                SELECT
                    id,
                    retrieval_config
                FROM public.knowledge_bases
                WHERE id = $1
                AND organization_id = $2
                AND status = 'active'
                LIMIT 1
            `,
            [knowledgeBaseId, organizationId]
        );

        if (!knowledgeBaseResult.rowCount) {
            throw createError(
                'Knowledge base not found or inactive.',
                404
            );
        }

        const embeddingResult = await generateQueryEmbeddings(
            originalQuery,
            fetchImpl
        );

        const candidateCount = Math.min(
            MAX_HYBRID_CANDIDATES,
            topK * 4
        );

        const variantRows = await Promise.all(
            embeddingResult.variants.map(variant =>
                retrieveVariantCandidates({
                    database,
                    organizationId,
                    knowledgeBaseId,
                    variant,
                    candidateCount,
                    scoreThreshold
                })
            )
        );

        const fusedCandidates = fuseCandidatesWithRRF(
            variantRows,
            MAX_HYBRID_CANDIDATES
        );

        const queryExpansion = {
            version: embeddingResult.expansion.version || '1.0.0',
            variant_count: embeddingResult.variants.length,
            variants: embeddingResult.variants.map(variant => ({
                variant_type: variant.variant_type,
                query: variant.query
            }))
        };

        if (!fusedCandidates.length) {
            return {
                success: true,
                knowledge_base_id: knowledgeBaseId,
                query: embeddingResult.normalizedQuery,
                original_query: originalQuery,
                query_preprocessing: embeddingResult.preprocessing,
                query_expansion: queryExpansion,
                retrieval_method: 'hybrid_rrf',
                reranking_method: 'cohere_rerank',
                embedding_model: EMBEDDING_MODEL,
                candidate_count: 0,
                result_count: 0,
                results: [],
                context: '',
                context_character_count: 0,
                context_document_count: 0,
                sources: [],
                context_truncated: false
            };
        }

        const rerankingResult = await callAIService(
            '/api/v1/knowledge/rerank-context',
            {
                query: embeddingResult.normalizedQuery,
                documents: fusedCandidates,
                top_n: topK,
                min_relevance_score: minRerankScore,
                max_context_characters: DEFAULT_MAX_CONTEXT_CHARACTERS
            },
            fetchImpl
        );

        const validatedResult = validateRerankingResponse(
            rerankingResult,
            topK
        );

        return {
            success: true,
            knowledge_base_id: knowledgeBaseId,
            query: embeddingResult.normalizedQuery,
            original_query: originalQuery,
            query_preprocessing: embeddingResult.preprocessing,
            query_expansion: queryExpansion,
            retrieval_method: 'hybrid_rrf',
            reranking_method: 'cohere_rerank',
            embedding_model: EMBEDDING_MODEL,
            candidate_count: fusedCandidates.length,
            result_count: validatedResult.results.length,
            results: validatedResult.results,
            context: validatedResult.context,
            context_character_count:
                validatedResult.context_character_count,
            context_document_count:
                validatedResult.context_document_count,
            sources: validatedResult.sources,
            context_truncated:
                validatedResult.context_truncated
        };
    };

    return { searchKnowledgeBase };
};


const productionService = createKnowledgeRetrievalService();

export const searchKnowledgeBase =
    productionService.searchKnowledgeBase;
