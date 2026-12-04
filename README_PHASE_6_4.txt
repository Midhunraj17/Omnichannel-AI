PHASE 6.4 - ADVANCED QUERY EXPANSION & RETRIEVAL ENHANCEMENT

Repository baseline:
- Midhunraj17/Omnichannel-AI
- Main branch commit: d6d4891042c8c8d6edaebce7524da62c22543358
- Commit message: Phase 6.3 completed

REPLACE these existing files completely:
1. ai-service/app/services/query_embedding_service.py
2. ai-service/app/api/routes/knowledge.py
3. backend/src/services/knowledge-retrieval.service.js

CREATE these new files:
1. ai-service/app/services/query_expansion.py
2. ai-service/tests/test_query_expansion.py
3. ai-service/tests/test_query_embedding_batch.py
4. backend/src/services/knowledge-query-expansion.service.test.js

No database migration is required. The implementation continues to use the existing
tenant-scoped public.search_knowledge_chunks_hybrid function and the existing Cohere
embedding/reranking configuration.

Implementation:
- Deterministic, bounded query expansion: primary, keyword, and safe synonym variants.
- Negative queries do not receive synonym expansion, preserving polarity.
- Query variants are embedded in one Cohere batch request.
- Backend executes the existing tenant-scoped hybrid retrieval once per variant.
- Duplicate chunks are merged using Reciprocal Rank Fusion (RRF, k=60).
- The fused candidate set is capped at 20 and passed through the existing Cohere reranker.
- Existing single-embedding response compatibility is retained.

TEST COMMANDS

PowerShell terminal 1:
cd C:\Users\mnmid\OMNICHANNEL-AI\ai-service
pytest -q

PowerShell terminal 2:
cd C:\Users\mnmid\OMNICHANNEL-AI\backend
npm test

Do not mark Phase 6.4 complete until both test commands pass locally.
