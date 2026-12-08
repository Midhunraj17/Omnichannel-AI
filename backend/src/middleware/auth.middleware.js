import { getSupabaseAuthClient } from '../config/supabase.js';

export const createAuthenticateUser = (authClient) => {
    return async (req, res, next) => {
        try {
            const authHeader = req.headers.authorization;

            if (!authHeader || !/^Bearer\s+/i.test(authHeader)) {
                return res.status(401).json({
                    success: false,
                    code: 'AUTH_TOKEN_MISSING',
                    message: 'Authentication token is required'
                });
            }

            const token = authHeader.replace(/^Bearer\s+/i, '').trim();

            if (!token) {
                return res.status(401).json({
                    success: false,
                    code: 'AUTH_TOKEN_INVALID',
                    message: 'Invalid authentication token'
                });
            }

            const client = authClient || getSupabaseAuthClient();

            const { data, error } = await client.auth.getUser(token);

            if (error || !data?.user?.id) {
                return res.status(401).json({
                    success: false,
                    code: 'AUTH_TOKEN_EXPIRED_OR_INVALID',
                    message: 'Invalid or expired authentication token'
                });
            }

            req.auth = {
                userId: data.user.id,
                user: data.user
            };

            return next();

        } catch (error) {
            console.error(
                'Authentication service error:',
                error.message
            );

            return res.status(503).json({
                success: false,
                code: 'AUTH_SERVICE_UNAVAILABLE',
                message: 'Authentication service temporarily unavailable'
            });
        }
    };
};


export const authenticateUser = createAuthenticateUser();