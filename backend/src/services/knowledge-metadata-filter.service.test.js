import test from 'node:test';
import assert from 'node:assert/strict';

import {
    filterCandidatesByMetadata,
    normalizeMetadataFilters,
    resolveKnowledgeBaseMetadataFilters
} from './knowledge-metadata-filter.service.js';

const ROWS = [
    { chunk_id: 'a', metadata: { category: 'billing', locale: 'en', priority: 3, tags: ['refund', 'order'], source: { type: 'pdf' } } },
    { chunk_id: 'b', metadata: { category: 'shipping', locale: 'en', priority: 1, tags: ['delivery'], source: { type: 'html' } } },
    { chunk_id: 'c', metadata: { category: 'billing', locale: 'ta', priority: 5, tags: ['invoice'], source: { type: 'pdf' } } },
    { chunk_id: 'd', metadata: {} }
];

test('filters metadata using equality and AND semantics', () => {
    const result = filterCandidatesByMetadata(ROWS, [
        { field: 'category', operator: 'eq', value: 'billing' },
        { field: 'locale', operator: 'eq', value: 'en' }
    ]);
    assert.deepEqual(result.rows.map(row => row.chunk_id), ['a']);
    assert.equal(result.filter_count, 2);
});

test('supports object shorthand as equality filters', () => {
    const result = filterCandidatesByMetadata(ROWS, { category: 'shipping' });
    assert.deepEqual(result.rows.map(row => row.chunk_id), ['b']);
});

test('supports safe nested metadata paths', () => {
    const result = filterCandidatesByMetadata(ROWS, [
        { field: 'source.type', operator: 'eq', value: 'pdf' }
    ]);
    assert.deepEqual(result.rows.map(row => row.chunk_id), ['a', 'c']);
});

test('supports in, not_in, contains and exists operators', () => {
    assert.deepEqual(
        filterCandidatesByMetadata(ROWS, [{ field: 'category', operator: 'in', value: ['billing'] }]).rows.map(row => row.chunk_id),
        ['a', 'c']
    );
    assert.deepEqual(
        filterCandidatesByMetadata(ROWS, [{ field: 'category', operator: 'not_in', value: ['billing'] }]).rows.map(row => row.chunk_id),
        ['b', 'd']
    );
    assert.deepEqual(
        filterCandidatesByMetadata(ROWS, [{ field: 'tags', operator: 'contains', value: 'refund' }]).rows.map(row => row.chunk_id),
        ['a']
    );
    assert.deepEqual(
        filterCandidatesByMetadata(ROWS, [{ field: 'locale', operator: 'exists', value: false }]).rows.map(row => row.chunk_id),
        ['d']
    );
});

test('supports numeric comparison operators', () => {
    assert.deepEqual(
        filterCandidatesByMetadata(ROWS, [{ field: 'priority', operator: 'gte', value: 3 }]).rows.map(row => row.chunk_id),
        ['a', 'c']
    );
    assert.deepEqual(
        filterCandidatesByMetadata(ROWS, [{ field: 'priority', operator: 'lt', value: 3 }]).rows.map(row => row.chunk_id),
        ['b']
    );
});

test('returns original candidates unchanged when filters are absent', () => {
    const result = filterCandidatesByMetadata(ROWS, null);
    assert.equal(result.rows, ROWS);
    assert.equal(result.filter_count, 0);
});

test('rejects unsupported operators and unsafe metadata paths', () => {
    assert.throws(
        () => normalizeMetadataFilters([{ field: 'category', operator: 'sql', value: 'billing' }]),
        /unsupported operator/
    );
    assert.throws(
        () => normalizeMetadataFilters([{ field: '__proto__.polluted', value: true }]),
        /invalid field path/
    );
});

test('rejects malformed and oversized filters', () => {
    assert.throws(() => normalizeMetadataFilters('category=billing'), /array or object/);
    assert.throws(
        () => normalizeMetadataFilters(Array.from({ length: 21 }, (_, i) => ({ field: `f${i}`, value: i }))),
        /at most 20/
    );
    assert.throws(
        () => normalizeMetadataFilters([{ field: 'priority', operator: 'gt', value: 'high' }]),
        /finite numeric/
    );
});

test('combines persisted knowledge-base filters with request filters', () => {
    const filters = resolveKnowledgeBaseMetadataFilters({
        retrievalConfig: {
            metadata_filters: [{ field: 'visibility', operator: 'eq', value: 'public' }]
        },
        requestFilters: [{ field: 'locale', operator: 'eq', value: 'en' }]
    });
    assert.deepEqual(filters, [
        { field: 'visibility', operator: 'eq', value: 'public' },
        { field: 'locale', operator: 'eq', value: 'en' }
    ]);
});

test('rejects invalid persisted retrieval configuration', () => {
    assert.throws(
        () => resolveKnowledgeBaseMetadataFilters({ retrievalConfig: 'not-json', requestFilters: null }),
        /configuration is invalid/
    );
});
