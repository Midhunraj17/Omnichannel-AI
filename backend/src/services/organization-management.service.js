import { pool } from '../config/database.js';


const createError = (message, statusCode) => {

    const error = new Error(message);

    error.statusCode = statusCode;

    return error;

};


const slugify = (value) => {

    return value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

};


export const createOrganizationManagementService = (
    database = pool
) => {


    // ========================================================
    // CREATE ORGANIZATION
    // ========================================================

    const createOrganization = async ({
        userId,
        name
    }) => {

        if (!userId || typeof userId !== 'string') {

            throw createError(
                'Authenticated user is required',
                401
            );

        }

        if (
            typeof name !== 'string' ||
            !name.trim() ||
            name.trim().length > 120
        ) {

            throw createError(
                'Organization name must contain 1-120 characters',
                400
            );

        }

        const client = await database.connect();

        try {

            await client.query('BEGIN');

            const baseSlug = slugify(name);

            if (!baseSlug) {

                throw createError(
                    'Organization name cannot generate a valid slug',
                    400
                );

            }


            const slug = `${baseSlug}-${crypto.randomUUID().slice(0, 8)}`;


            const organizationResult = await client.query(

                `
                INSERT INTO public.organizations (
                    name,
                    slug
                )

                VALUES ($1, $2)

                RETURNING
                    id,
                    name,
                    slug,
                    created_at,
                    updated_at;
                `,

                [
                    name.trim(),
                    slug
                ]

            );


            const organization = organizationResult.rows[0];


            // Creator automatically becomes organization owner.

            const membershipResult = await client.query(

                `
                INSERT INTO public.organization_members (

                    organization_id,
                    user_id,
                    role,
                    status

                )

                VALUES ($1, $2, 'owner', 'active')

                RETURNING
                    id,
                    organization_id,
                    user_id,
                    role,
                    status;
                `,

                [
                    organization.id,
                    userId
                ]

            );


            // Initialize organization settings.

            await client.query(

                `
                INSERT INTO public.organization_settings (

                    organization_id,
                    settings

                )

                VALUES ($1, '{}'::JSONB)

                ON CONFLICT (organization_id)
                DO NOTHING;
                `,

                [
                    organization.id
                ]

            );


            await client.query('COMMIT');


            return {

                ...organization,

                membership: membershipResult.rows[0]

            };


        } catch (error) {

            await client.query('ROLLBACK');

            if (error.code === '23505') {

                throw createError(
                    'Organization already exists or membership conflicts',
                    409
                );

            }

            throw error;

        } finally {

            client.release();

        }

    };


    // ========================================================
    // GET ORGANIZATION
    // ========================================================

    const getOrganization = async (organizationId) => {

        const result = await database.query(

            `
            SELECT

                o.id,
                o.name,
                o.slug,
                o.created_at,
                o.updated_at,

                os.settings

            FROM public.organizations o

            LEFT JOIN public.organization_settings os

                ON os.organization_id = o.id

            WHERE o.id = $1

            LIMIT 1;
            `,

            [
                organizationId
            ]

        );


        return result.rows[0] || null;

    };


    // ========================================================
    // UPDATE ORGANIZATION PROFILE
    // ========================================================

    const updateOrganization = async ({
        organizationId,
        name,
        slug
    }) => {

        if (!name && !slug) {

            throw createError(
                'At least one organization field is required',
                400
            );

        }


        if (
            name !== undefined &&
            (
                typeof name !== 'string' ||
                !name.trim() ||
                name.trim().length > 120
            )
        ) {

            throw createError(
                'Invalid organization name',
                400
            );

        }


        if (
            slug !== undefined &&
            (
                typeof slug !== 'string' ||
                !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
                slug.length > 100
            )
        ) {

            throw createError(
                'Invalid organization slug',
                400
            );

        }


        try {

            const result = await database.query(

                `
                UPDATE public.organizations

                SET

                    name = COALESCE($2, name),

                    slug = COALESCE($3, slug),

                    updated_at = NOW()

                WHERE id = $1

                RETURNING
                    id,
                    name,
                    slug,
                    created_at,
                    updated_at;
                `,

                [
                    organizationId,
                    name === undefined ? null : name.trim(),
                    slug === undefined ? null : slug
                ]

            );


            return result.rows[0] || null;


        } catch (error) {

            if (error.code === '23505') {

                throw createError(
                    'Organization slug is already in use',
                    409
                );

            }

            throw error;

        }

    };


    // ========================================================
    // GET ORGANIZATION SETTINGS
    // ========================================================

    const getOrganizationSettings = async (
        organizationId
    ) => {

        const result = await database.query(

            `
            SELECT

                organization_id,
                settings,
                updated_at

            FROM public.organization_settings

            WHERE organization_id = $1

            LIMIT 1;
            `,

            [
                organizationId
            ]

        );


        return result.rows[0] || null;

    };


    // ========================================================
    // UPDATE ORGANIZATION SETTINGS
    // ========================================================

    const updateOrganizationSettings = async ({
        organizationId,
        settings
    }) => {

        if (
            !settings ||
            typeof settings !== 'object' ||
            Array.isArray(settings)
        ) {

            throw createError(
                'Settings must be a valid JSON object',
                400
            );

        }


        const result = await database.query(

            `
            INSERT INTO public.organization_settings (

                organization_id,
                settings,
                updated_at

            )

            VALUES ($1, $2::JSONB, NOW())

            ON CONFLICT (organization_id)

            DO UPDATE SET

                settings = EXCLUDED.settings,

                updated_at = NOW()

            RETURNING
                organization_id,
                settings,
                updated_at;
            `,

            [
                organizationId,
                JSON.stringify(settings)
            ]

        );


        return result.rows[0];

    };


    return {

        createOrganization,

        getOrganization,

        updateOrganization,

        getOrganizationSettings,

        updateOrganizationSettings

    };

};


export const organizationManagementService =
    createOrganizationManagementService();