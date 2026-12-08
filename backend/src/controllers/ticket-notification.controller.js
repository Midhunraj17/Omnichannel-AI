import {

    listNotifications,

    getUnreadCount,

    markNotificationAsRead,

    markAllNotificationsAsRead

} from '../services/ticket-notification.service.js';


// =====================================================
// CONTROLLER FACTORY
// =====================================================

export const createTicketNotificationController = ({

    listNotificationsFn = listNotifications,

    getUnreadCountFn = getUnreadCount,

    markNotificationAsReadFn = markNotificationAsRead,

    markAllNotificationsAsReadFn =
        markAllNotificationsAsRead

} = {}) => {


    const getContext = (req) => ({

        organizationId: req.organization.id,

        memberId: req.organization.memberId,

        role: req.organization.role

    });


    // =================================================
    // 1. LIST NOTIFICATIONS
    // =================================================

    const list = async (req, res, next) => {

        try {

            const result = await listNotificationsFn({

                ...getContext(req),

                page: req.query.page,

                limit: req.query.limit,

                unreadOnly:
                    req.query.unreadOnly === 'true'

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // =================================================
    // 2. UNREAD COUNT
    // =================================================

    const unreadCount = async (req, res, next) => {

        try {

            const result = await getUnreadCountFn({

                ...getContext(req)

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // =================================================
    // 3. MARK AS READ
    // =================================================

    const markAsRead = async (req, res, next) => {

        try {

            const result =
                await markNotificationAsReadFn({

                    ...getContext(req),

                    notificationId:
                        req.params.notificationId

                });


            return res.status(200).json({

                success: true,

                message:
                    'Notification marked as read.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // =================================================
    // 4. MARK ALL AS READ
    // =================================================

    const markAllAsRead = async (req, res, next) => {

        try {

            const result =
                await markAllNotificationsAsReadFn({

                    ...getContext(req)

                });


            return res.status(200).json({

                success: true,

                message:
                    'Notifications marked as read.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    return {

        list,

        unreadCount,

        markAsRead,

        markAllAsRead

    };

};


// =====================================================
// PRODUCTION CONTROLLER
// =====================================================

export const ticketNotificationController =
    createTicketNotificationController();