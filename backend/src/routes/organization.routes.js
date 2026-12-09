import express from 'express';

import {
    authenticateUser
} from '../middleware/auth.middleware.js';

import {
    requireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';

import {
    organizationManagementService
} from '../services/organization-management.service.js';


const router = express.Router();


router.use(authenticateUser);


// ============================================================
// CREATE ORGANIZATION
// ============================================================

router.post(

    '/',

    async (req, res, next) => {

        try {

            const organization =
                await organizationManagementService.createOrganization({

                    userId: req.auth.userId,

                    name: req.body.name

                });


            return res.status(201).json({

                success: true,

                message: 'Organization created successfully',

                data: {
                    organization
                }

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// GET CURRENT ORGANIZATION
// ============================================================

router.get(

    '/current',

    requireOrganization,

    async (req, res, next) => {

        try {

            const organization =
                await organizationManagementService.getOrganization(
                    req.organization.id
                );


            if (!organization) {

                return res.status(404).json({

                    success: false,

                    message: 'Organization not found'

                });

            }


            return res.status(200).json({

                success: true,

                data: {
                    organization
                }

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// UPDATE ORGANIZATION
// ============================================================

router.patch(

    '/current',

    requireOrganization,

    requireRoles('owner', 'admin'),

    async (req, res, next) => {

        try {

            const organization =
                await organizationManagementService.updateOrganization({

                    organizationId: req.organization.id,

                    name: req.body.name,

                    slug: req.body.slug

                });


            if (!organization) {

                return res.status(404).json({

                    success: false,

                    message: 'Organization not found'

                });

            }


            return res.status(200).json({

                success: true,

                message: 'Organization updated successfully',

                data: {
                    organization
                }

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// GET ORGANIZATION SETTINGS
// ============================================================

router.get(

    '/current/settings',

    requireOrganization,

    async (req, res, next) => {

        try {

            const settings =
                await organizationManagementService.getOrganizationSettings(
                    req.organization.id
                );


            return res.status(200).json({

                success: true,

                data: {
                    settings
                }

            });


        } catch (error) {

            next(error);

        }

    }

);


// ============================================================
// UPDATE ORGANIZATION SETTINGS
// ============================================================

router.put(

    '/current/settings',

    requireOrganization,

    requireRoles('owner', 'admin'),

    async (req, res, next) => {

        try {

            const settings =
                await organizationManagementService.updateOrganizationSettings({

                    organizationId: req.organization.id,

                    settings: req.body.settings

                });


            return res.status(200).json({

                success: true,

                message: 'Organization settings updated successfully',

                data: {
                    settings
                }

            });


        } catch (error) {

            next(error);

        }

    }

);


export default router;