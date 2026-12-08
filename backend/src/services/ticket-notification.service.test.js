import test from 'node:test';

import assert from 'node:assert/strict';

import {
    createTicketNotificationService
} from './ticket-notification.service.js';


const ORGANIZATION_ID =
    '11111111-1111-4111-8111-111111111111';

const MEMBER_ID =
    '22222222-2222-4222-8222-222222222222';

const NOTIFICATION_ID =
    '33333333-3333-4333-8333-333333333333';

const OTHER_NOTIFICATION_ID =
    '44444444-4444-4444-8444-444444444444';


const context = {

    organizationId: ORGANIZATION_ID,

    memberId: MEMBER_ID,

    role: 'owner'

};


// =====================================================
// MOCK DATABASE
// =====================================================

const createMockPool = (responses = []) => {

    const calls = [];

    let index = 0;


    const query = async (sql, params = []) => {

        calls.push({

            sql: sql.replace(/\s+/g, ' ').trim(),

            params

        });


        const response = responses[index++] ?? {

            rows: [],

            rowCount: 0

        };


        if (response instanceof Error) {

            throw response;

        }


        return response;

    };


    return {

        calls,

        query

    };

};


// =====================================================
// 1. LIST NOTIFICATIONS
// =====================================================

test(

    'listNotifications returns paginated notifications',

    async () => {

        const mock = createMockPool([

            {

                rows: [

                    {

                        total: 2

                    }

                ],

                rowCount: 1

            },

            {

                rows: [

                    {

                        id: NOTIFICATION_ID,

                        title: 'Ticket escalation detected',

                        read_at: null

                    },

                    {

                        id: OTHER_NOTIFICATION_ID,

                        title: 'Another notification',

                        read_at: null

                    }

                ],

                rowCount: 2

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        const result =
            await service.listNotifications({

                ...context

            });


        assert.equal(

            result.notifications.length,

            2

        );


        assert.deepEqual(

            result.pagination,

            {

                page: 1,

                limit: 20,

                total: 2,

                totalPages: 1

            }

        );


        assert.equal(

            mock.calls.length,

            2

        );

    }

);


// =====================================================
// 2. UNREAD FILTER
// =====================================================

test(

    'listNotifications applies unread filter',

    async () => {

        const mock = createMockPool([

            {

                rows: [

                    {

                        total: 1

                    }

                ],

                rowCount: 1

            },

            {

                rows: [

                    {

                        id: NOTIFICATION_ID,

                        read_at: null

                    }

                ],

                rowCount: 1

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        const result =
            await service.listNotifications({

                ...context,

                unreadOnly: true

            });


        assert.equal(

            result.notifications.length,

            1

        );


        assert.ok(

            mock.calls[0].sql.includes(
                'AND read_at IS NULL'
            )

        );

    }

);


// =====================================================
// 3. UNREAD COUNT
// =====================================================

test(

    'getUnreadCount returns unread notification count',

    async () => {

        const mock = createMockPool([

            {

                rows: [

                    {

                        unread_count: 5

                    }

                ],

                rowCount: 1

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        const result =
            await service.getUnreadCount({

                ...context

            });


        assert.deepEqual(

            result,

            {

                unreadCount: 5

            }

        );

    }

);


// =====================================================
// 4. MARK SINGLE NOTIFICATION AS READ
// =====================================================

test(

    'markNotificationAsRead updates notification',

    async () => {

        const mock = createMockPool([

            {

                rows: [

                    {

                        id: NOTIFICATION_ID,

                        read_at: '2026-12-08T10:00:00Z'

                    }

                ],

                rowCount: 1

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        const result =
            await service.markNotificationAsRead({

                ...context,

                notificationId: NOTIFICATION_ID

            });


        assert.equal(

            result.id,

            NOTIFICATION_ID

        );


        assert.ok(result.read_at);

    }

);


// =====================================================
// 5. MARK ALL AS READ
// =====================================================

test(

    'markAllNotificationsAsRead updates unread records',

    async () => {

        const mock = createMockPool([

            {

                rows: [

                    {

                        id: NOTIFICATION_ID

                    },

                    {

                        id: OTHER_NOTIFICATION_ID

                    }

                ],

                rowCount: 2

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        const result =
            await service.markAllNotificationsAsRead({

                ...context

            });


        assert.deepEqual(

            result,

            {

                updatedCount: 2

            }

        );

    }

);


// =====================================================
// 6. INVALID ORGANIZATION
// =====================================================

test(

    'rejects invalid organization context',

    async () => {

        const mock = createMockPool();


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        await assert.rejects(

            service.getUnreadCount({

                ...context,

                organizationId: 'invalid'

            }),

            {

                message:
                    'Invalid notification authorization context.'

            }

        );


        assert.equal(

            mock.calls.length,

            0

        );

    }

);


// =====================================================
// 7. INVALID NOTIFICATION ID
// =====================================================

test(

    'rejects invalid notification ID',

    async () => {

        const mock = createMockPool();


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        await assert.rejects(

            service.markNotificationAsRead({

                ...context,

                notificationId: 'invalid'

            }),

            {

                message: 'Invalid notification ID.'

            }

        );


        assert.equal(

            mock.calls.length,

            0

        );

    }

);


// =====================================================
// 8. PREVENT CROSS-USER ACCESS
// =====================================================

test(

    'cannot mark another user notification as read',

    async () => {

        const mock = createMockPool([

            {

                rows: [],

                rowCount: 0

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        await assert.rejects(

            service.markNotificationAsRead({

                ...context,

                notificationId: NOTIFICATION_ID

            }),

            {

                message: 'Notification not found.'

            }

        );


    }

);


// =====================================================
// 9. PAGINATION BOUNDS
// =====================================================

test(

    'notification pagination enforces maximum limit',

    async () => {

        const mock = createMockPool([

            {

                rows: [

                    {

                        total: 0

                    }

                ],

                rowCount: 1

            },

            {

                rows: [],

                rowCount: 0

            }

        ]);


        const service =
            createTicketNotificationService({

                dbPool: mock

            });


        await service.listNotifications({

            ...context,

            page: -5,

            limit: 500

        });


        assert.equal(

            mock.calls[1].params[2],

            100

        );


        assert.equal(

            mock.calls[1].params[3],

            0

        );

    }

);