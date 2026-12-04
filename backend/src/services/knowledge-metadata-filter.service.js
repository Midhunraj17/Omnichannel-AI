const MAX_FILTERS = 20;
const MAX_FIELD_PATH_LENGTH = 128;
const MAX_STRING_VALUE_LENGTH = 1000;

const ALLOWED_OPERATORS = new Set([
    "eq", "neq", "in", "not_in", "contains", "exists",
    "gt", "gte", "lt", "lte"
]);

const isPlainObject = value =>
    value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype
        || Object.getPrototypeOf(value) === null);

const isScalar = value =>
    value === null
    || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value))
    || (typeof value === "string" && value.length <= MAX_STRING_VALUE_LENGTH);

const createFilterError = message => {
    const error = new Error(message);
    error.statusCode = 400;
    return error;
};

const parseRetrievalConfig = value => {
    if (value == null) return {};
    if (isPlainObject(value)) return value;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            if (isPlainObject(parsed)) return parsed;
        } catch {
            // Invalid persisted configuration is rejected below.
        }
    }
    const error = new Error("Knowledge base retrieval configuration is invalid.");
    error.statusCode = 500;
    throw error;
};

/**
 * Accepted forms:
 *   [{ field: "category", operator: "eq", value: "billing" }]
 *   { category: "billing" } // shorthand for equality filters
 *
 * Multiple filters use AND semantics. Fields are read only from chunk.metadata.
 */
export const normalizeMetadataFilters = filters => {
    if (filters == null) return [];
    let input = filters;

    if (isPlainObject(input)) {
        input = Object.entries(input).map(([field, value]) => ({
            field, operator: "eq", value
        }));
    }

    if (!Array.isArray(input) || input.length > MAX_FILTERS) {
        throw createFilterError(`Metadata filters must be an array or object with at most ${MAX_FILTERS} entries.`);
    }

    return input.map((filter, index) => {
        if (!isPlainObject(filter)) {
            throw createFilterError(`Metadata filter at index ${index} must be an object.`);
        }

        const { field, operator = "eq", value } = filter;
        if (
            typeof field !== "string"
            || !field.trim()
            || field.length > MAX_FIELD_PATH_LENGTH
            || field.split(".").some(part =>
                !part || part === "__proto__" || part === "prototype" || part === "constructor"
            )
        ) {
            throw createFilterError(`Metadata filter at index ${index} has an invalid field path.`);
        }

        if (typeof operator !== "string" || !ALLOWED_OPERATORS.has(operator)) {
            throw createFilterError(`Metadata filter at index ${index} uses an unsupported operator.`);
        }

        if (operator === "exists") {
            if (typeof value !== "boolean") {
                throw createFilterError(`The exists operator at index ${index} requires a boolean value.`);
            }
        } else if (operator === "in" || operator === "not_in") {
            if (
                !Array.isArray(value)
                || value.length < 1
                || value.length > 50
                || !value.every(isScalar)
            ) {
                throw createFilterError(`The ${operator} operator at index ${index} requires 1 to 50 scalar values.`);
            }
        } else if (operator === "contains") {
            if (!isScalar(value) || value === null) {
                throw createFilterError(`The contains operator at index ${index} requires a non-null scalar value.`);
            }
        } else if (["gt", "gte", "lt", "lte"].includes(operator)) {
            if (typeof value !== "number" || !Number.isFinite(value)) {
                throw createFilterError(`The ${operator} operator at index ${index} requires a finite numeric value.`);
            }
        } else if (!isScalar(value)) {
            throw createFilterError(`Metadata filter at index ${index} requires a scalar value.`);
        }

        return {
            field: field.trim(),
            path: field.trim().split("."),
            operator,
            value
        };
    });
};

const readMetadataPath = (metadata, path) => {
    let current = metadata;
    for (const segment of path) {
        if (!isPlainObject(current) || !Object.hasOwn(current, segment)) {
            return { exists: false, value: undefined };
        }
        current = current[segment];
    }
    return { exists: true, value: current };
};

const matchesFilter = (metadata, filter) => {
    const actual = readMetadataPath(metadata, filter.path);
    const expected = filter.value;

    switch (filter.operator) {
        case "exists":
            return actual.exists === expected;
        case "eq":
            return actual.exists && actual.value === expected;
        case "neq":
            return !actual.exists || actual.value !== expected;
        case "in":
            return actual.exists && filter.value.includes(actual.value);
        case "not_in":
            return !actual.exists || !filter.value.includes(actual.value);
        case "contains":
            if (!actual.exists) return false;
            if (typeof actual.value === "string" && typeof expected === "string") {
                return actual.value.includes(expected);
            }
            if (Array.isArray(actual.value)) {
                return actual.value.includes(expected);
            }
            return false;
        case "gt":
            return actual.exists && typeof actual.value === "number" && actual.value > expected;
        case "gte":
            return actual.exists && typeof actual.value === "number" && actual.value >= expected;
        case "lt":
            return actual.exists && typeof actual.value === "number" && actual.value < expected;
        case "lte":
            return actual.exists && typeof actual.value === "number" && actual.value <= expected;
        default:
            return false;
    }
};

export const filterCandidatesByMetadata = (rows, filters) => {
    if (!Array.isArray(rows)) {
        throw new TypeError("Metadata filtering expects a candidate array.");
    }
    const normalized = normalizeMetadataFilters(filters);
    if (!normalized.length) {
        return { rows, filter_count: 0, input_count: rows.length, matched_count: rows.length };
    }

    const matched = rows.filter(row =>
        normalized.every(filter => matchesFilter(
            isPlainObject(row?.metadata) ? row.metadata : {},
            filter
        ))
    );

    return {
        rows: matched,
        filter_count: normalized.length,
        input_count: rows.length,
        matched_count: matched.length
    };
};

export const resolveKnowledgeBaseMetadataFilters = ({
    retrievalConfig,
    requestFilters
}) => {
    const config = parseRetrievalConfig(retrievalConfig);
    const configured = normalizeMetadataFilters(
        config.metadata_filters ?? config.metadataFilters ?? []
    );
    const requested = normalizeMetadataFilters(requestFilters);
    return [...configured, ...requested].map(({ field, operator, value }) => ({
        field, operator, value
    }));
};
