import { pool } from '../config/database.js';

export const resolveOrganizationMembership = async (
    userId,
    organizationId
) => {
    const query = `
        SELECT
            id,
            organization_id,
            user_id,
            role,
            status
        FROM public.organization_members
        WHERE organization_id = $1
          AND user_id = $2
          AND status = 'active'
        LIMIT 1;
    `;

    const result = await pool.query(query, [
        organizationId,
        userId
    ]);

    return result.rows[0] || null;
};


export const listUserOrganizations = async (userId) => {
    const query = `
        SELECT
            om.id AS member_id,
            om.organization_id,
            om.role,
            om.status,
            o.name AS organization_name,
            o.slug AS organization_slug
        FROM public.organization_members om
        INNER JOIN public.organizations o
            ON o.id = om.organization_id
        WHERE om.user_id = $1
          AND om.status = 'active'
        ORDER BY o.name ASC;
    `;

    const result = await pool.query(query, [userId]);

    return result.rows;
};