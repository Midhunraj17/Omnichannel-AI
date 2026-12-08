const normalizeOrigin = (value) => {
    if (!value) {
        return null;
    }

    try {
        return new URL(value).origin;
    } catch {
        return null;
    }
};

export const createCorsOptions = ({
    frontendUrl,
    frontendUrls = []
} = {}) => {

    const configuredOrigins = [
        frontendUrl,
        ...frontendUrls
    ];

    const allowedOrigins = new Set(
        configuredOrigins
            .map(normalizeOrigin)
            .filter(Boolean)
    );

    if (allowedOrigins.size === 0) {
        allowedOrigins.add('http://localhost:5173');
    }

    return {
        origin(origin, callback) {

            // Allow requests without browser Origin headers.
            // These include server-to-server and local CLI requests.
            if (!origin) {
                return callback(null, true);
            }

            const normalizedOrigin = normalizeOrigin(origin);

            if (
                normalizedOrigin &&
                allowedOrigins.has(normalizedOrigin)
            ) {
                return callback(null, true);
            }

            const error = new Error(
                `Origin ${origin} is not allowed by CORS`
            );

            error.statusCode = 403;

            return callback(error);
        }
    };
};