PHASE 6.5 - METADATA-AWARE RETRIEVAL & FILTERING

Repository: Midhunraj17/Omnichannel-AI
Baseline inspected: main branch commit 7e7edbb91fc08d03727220e1752705db7a4286b9.
That commit contains the Phase 6.4 query-expansion implementation (its commit title says
"Phase 6.5 Completed", but its README and diff identify the code as Phase 6.4).

EXTRACT
Extract this ZIP at:
C:\Users\mnmid\OMNICHANNEL-AI

REPLACE COMPLETELY
1. backend/src/services/knowledge-retrieval.service.js

CREATE NEW FILES
1. backend/src/services/knowledge-metadata-filter.service.js
2. backend/src/services/knowledge-metadata-filter.service.test.js
3. backend/src/services/knowledge-metadata-retrieval.service.test.js

PHASE 6.5 BEHAVIOUR
- Reads metadata_filters from the selected knowledge base's retrieval_config JSONB.
- Also accepts optional request-level metadataFilters in the service input.
- Configured and request-level filters are combined using AND semantics.
- Filters operate only on each retrieved chunk's metadata JSON object.
- Supports eq, neq, in, not_in, contains, exists, gt, gte, lt and lte.
- Supports nested metadata paths such as source.type.
- Rejects malformed filters, unsafe prototype paths, unsupported operators and oversized values.
- Applies filters to each variant's candidate rows before RRF fusion and reranking.
- Increases the per-variant candidate window to at most 96 only when filters are active,
  reducing under-filled results for selective filters.
- Preserves the existing tenant-scoped SQL function, embedding API, query expansion,
  RRF fusion, reranking contract and response fields.
- Adds metadata_filtering diagnostics to the retrieval response.

CONFIGURATION EXAMPLE
The knowledge_bases.retrieval_config JSONB can contain:

{
  "metadata_filters": [
    { "field": "category", "operator": "eq", "value": "billing" },
    { "field": "locale", "operator": "in", "value": ["en", "ta"] }
  ]
}

A simple object shorthand is also accepted:
{
  "metadata_filters": {
    "category": "billing",
    "locale": "en"
  }
}

No database migration is required. The implementation uses the existing retrieval_config
column and the existing chunk metadata JSONB column. No SQL function signature changes.

TEST
PowerShell:
cd C:\Users\mnmid\OMNICHANNEL-AI\backend
npm test

The repository's npm test command runs the complete Node test suite. Do not mark Phase 6.5
complete until the full suite passes locally. If a failure occurs, share the complete
terminal output; do not manually edit individual lines.
