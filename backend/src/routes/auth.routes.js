import express from 'express';

import {
    authenticateUser
} from '../middleware/auth.middleware.js';

import {
    requireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';

import {
    listUserOrganizations
} from '../services/organization.service.js';

const router = express.Router();


// 1. List organizations belonging to authenticated user.
router.get(
    '/organizations',
    authenticateUser,
    async (req, res, next) => {
        try {
            const organizations = await listUserOrganizations(
                req.auth.userId
            );

            return res.status(200).json({
                success: true,
                data: {
                    organizations,
                    total: organizations.length
                }
            });

        } catch (error) {
            return next(error);
        }
    }
);


// 2. Resolve active organization context.
// The middleware verifies the user's membership against the
// organization ID supplied in X-Organization-Id.
router.get(
    '/context',
    authenticateUser,
    requireOrganization,
    (req, res) => {
        res.status(200).json({
            success: true,
            message: 'Authentication and organization authorization successful',
            data: {
                user: {
                    id: req.auth.userId,
                    email: req.auth.user?.email || null
                },
                organization: {
                    id: req.organization.id,
                    memberId: req.organization.memberId,
                    role: req.organization.role
                }
            }
        });
    }
);


// 3. Admin-only authorization test.
router.get(
    '/admin-context',
    authenticateUser,
    requireOrganization,
    requireRoles('owner', 'admin'),
    (req, res) => {
        res.status(200).json({
            success: true,
            message: 'Admin authorization successful',
            organization: {
                id: req.organization.id,
                role: req.organization.role
            }
        });
    }
);


export default router;