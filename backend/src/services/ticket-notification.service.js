import { pool } from '../config/database.js';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const createError = (message, statusCode) => {

    const error = new Error(message);

    error.statusCode = statusCode;

    return error;

};


// =====================================================
// VALIDATE CONTEXT
// =====================================================

const validateContext = ({
    organizationId,
    memberId,
    role
}) => {

    if (
        !UUID_REGEX.test(organizationId ?? '') ||
        !UUID_REGEX.test(memberId ?? '')
    ) {

        throw createError(
            'Invalid notification authorization context.',
            403
        );

    }


    if (
        ![
            'owner',
            'admin',
            'support_agent'
        ].includes(role)
    ) {

        throw createError(
            'Unauthorized notification operation.',
            403
        );

    }

};


// =====================================================
// VALIDATE NOTIFICATION ID
// =====================================================

const validateNotificationId = (notificationId) => {

    if (!UUID_REGEX.test(notificationId ?? '')) {

        throw createError(
            'Invalid notification ID.',
            400
        );

    }

};


// =====================================================
// SERVICE FACTORY
// =====================================================

export const createTicketNotificationService = ({

    dbPool = pool

} = {}) => {


    // =================================================
    // 1. LIST NOTIFICATIONS
    // =================================================

    const listNotifications = async ({

        organizationId,

        memberId,

        role,

        page = 1,

        limit = 20,

        unreadOnly = false

    }) => {

        validateContext({
            organizationId,
            memberId,
            role
        });


        const safePage = Math.max(
            1,
            Number.parseInt(page, 10) || 1
        );


        const safeLimit = Math.min(
            100,
            Math.max(
                1,
                Number.parseInt(limit, 10) || 20
            )
        );


        const offset =
            (safePage - 1) * safeLimit;


        const unreadFilter =
            unreadOnly === true ||
            unreadOnly === 'true';


        const filter = unreadFilter
            ? 'AND read_at IS NULL'
            : '';


        const values = [
            organizationId,
            memberId
        ];


        // ---------------------------------------------
        // TOTAL COUNT
        // ---------------------------------------------

        const countResult = await dbPool.query(

            `
                SELECT

                    COUNT(*)::INTEGER AS total

                FROM public.ticket_notifications

                WHERE organization_id = $1

                  AND recipient_member_id = $2

                  ${filter};
            `,

            values

        );


        // ---------------------------------------------
        // NOTIFICATION RECORDS
        // ---------------------------------------------

        const result = await dbPool.query(

            `
                SELECT

                    id,

                    organization_id,

                    recipient_member_id,

                    ticket_id,

                    notification_type,

                    title,

                    body,

                    payload,

                    created_at,

                    read_at

                FROM public.ticket_notifications

                WHERE organization_id = $1

                  AND recipient_member_id = $2

                  ${filter}

                ORDER BY created_at DESC

                LIMIT $3

                OFFSET $4;
            `,

            [
                ...values,
                safeLimit,
                offset
            ]

        );


        return {

            notifications: result.rows,

            pagination: {

                page: safePage,

                limit: safeLimit,

                total: Number(
                    countResult.rows[0]?.total ?? 0
                ),

                totalPages: Math.ceil(
                    Number(
                        countResult.rows[0]?.total ?? 0
                    ) / safeLimit
                )

            }

        };

    };


    // =================================================
    // 2. GET UNREAD COUNT
    // =================================================

    const getUnreadCount = async ({

        organizationId,

        memberId,

        role

    }) => {

        validateContext({
            organizationId,
            memberId,
            role
        });


        const result = await dbPool.query(

            `
                SELECT

                    COUNT(*)::INTEGER AS unread_count

                FROM public.ticket_notifications

                WHERE organization_id = $1

                  AND recipient_member_id = $2

                  AND read_at IS NULL;
            `,

            [
                organizationId,
                memberId
            ]

        );


        return {

            unreadCount: Number(
                result.rows[0]?.unread_count ?? 0
            )

        };

    };


    // =================================================
    // 3. MARK SINGLE NOTIFICATION AS READ
    // =================================================

    const markNotificationAsRead = async ({

        organizationId,

        memberId,

        role,

        notificationId

    }) => {

        validateContext({
            organizationId,
            memberId,
            role
        });


        validateNotificationId(notificationId);


        const result = await dbPool.query(

            `
                UPDATE public.ticket_notifications

                SET read_at = COALESCE(
                    read_at,
                    NOW()
                )

                WHERE id = $1

                  AND organization_id = $2

                  AND recipient_member_id = $3

                RETURNING *;
            `,

            [
                notificationId,
                organizationId,
                memberId
            ]

        );


        if (result.rowCount === 0) {

            throw createError(
                'Notification not found.',
                404
            );

        }


        return result.rows[0];

    };


    // =================================================
    // 4. MARK ALL NOTIFICATIONS AS READ
    // =================================================

    const markAllNotificationsAsRead = async ({

        organizationId,

        memberId,

        role

    }) => {

        validateContext({
            organizationId,
            memberId,
            role
        });


        const result = await dbPool.query(

            `
                UPDATE public.ticket_notifications

                SET read_at = NOW()

                WHERE organization_id = $1

                  AND recipient_member_id = $2

                  AND read_at IS NULL

                RETURNING id;
            `,

            [
                organizationId,
                memberId
            ]

        );


        return {

            updatedCount: result.rowCount

        };

    };


    return {

        listNotifications,

        getUnreadCount,

        markNotificationAsRead,

        markAllNotificationsAsRead

    };

};


// =====================================================
// PRODUCTION SERVICE
// =====================================================

const ticketNotificationService =
    createTicketNotificationService();


export const listNotifications =
    ticketNotificationService.listNotifications;


export const getUnreadCount =
    ticketNotificationService.getUnreadCount;


export const markNotificationAsRead =
    ticketNotificationService.markNotificationAsRead;


export const markAllNotificationsAsRead =
    ticketNotificationService.markAllNotificationsAsRead;