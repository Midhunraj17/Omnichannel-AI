import test, {
    before,
    after
} from 'node:test';

import assert from 'node:assert/strict';

import express from 'express';

import {
    createTicketRouter
} from '../routes/ticket.routes.js';

import {
    createRequireOrganization,
    requireRoles
} from '../middleware/organization.middleware.js';

import {
    createTicketNotificationController
} from '../controllers/ticket-notification.controller.js';

import {
    createTicketNotificationService
} from './ticket-notification.service.js';

import {
    createServer
} from 'node:http';


// =====================================================
// TEST IDENTIFIERS
// =====================================================

const ORGANIZATION_A =
    '11111111-1111-4111-8111-111111111111';

const ORGANIZATION_B =
    '22222222-2222-4222-8222-222222222222';

const MEMBER_A =
    '33333333-3333-4333-8333-333333333333';

const MEMBER_B =
    '44444444-4444-4444-8444-444444444444';

const NOTIFICATION_ID =
    '55555555-5555-4555-8555-555555555555';


// =====================================================
// MOCK DATABASE
// =====================================================

const databaseCalls = [];

const mockDatabase = {

    async query(sql, params = []) {

        const normalizedSQL =
            sql.replace(/\s+/g, ' ').trim();

        databaseCalls.push({
            sql: normalizedSQL,
            params
        });


        // ---------------------------------------------
        // NOTIFICATION TOTAL COUNT
        // ---------------------------------------------

        if (
            normalizedSQL.includes(
                'COUNT(*)::INTEGER AS total'
            )
        ) {

            return {
                rows: [
                    {
                        total: 2
                    }
                ],
                rowCount: 1
            };

        }


        // ---------------------------------------------
        // UNREAD COUNT
        // ---------------------------------------------

        if (
            normalizedSQL.includes(
                'AS unread_count'
            )
        ) {

            return {
                rows: [
                    {
                        unread_count: 3
                    }
                ],
                rowCount: 1
            };

        }


        // ---------------------------------------------
        // LIST NOTIFICATIONS
        // ---------------------------------------------

        if (
            normalizedSQL.startsWith('SELECT') &&
            normalizedSQL.includes(
                'FROM public.ticket_notifications'
            )
        ) {

            return {
                rows: [
                    {
                        id: NOTIFICATION_ID,

                        organization_id:
                            params[0],

                        recipient_member_id:
                            params[1],

                        ticket_id:
                            '66666666-6666-4666-8666-666666666666',

                        notification_type:
                            'ticket_escalated',

                        title:
                            'Ticket escalation detected',

                        body:
                            'A ticket has been escalated.',

                        payload: {
                            escalation_level: 2
                        },

                        read_at: null,

                        created_at:
                            '2026-12-08T10:00:00.000Z'
                    },

                    {
                        id:
                            '77777777-7777-4777-8777-777777777777',

                        organization_id:
                            params[0],

                        recipient_member_id:
                            params[1],

                        ticket_id:
                            '88888888-8888-4888-8888-888888888888',

                        notification_type:
                            'ticket_escalated',

                        title:
                            'Another ticket escalation',

                        body:
                            'Another ticket was escalated.',

                        payload: {},

                        read_at: null,

                        created_at:
                            '2026-12-08T09:00:00.000Z'
                    }

                ],

                rowCount: 2
            };

        }


        // ---------------------------------------------
        // MARK SINGLE NOTIFICATION AS READ
        // ---------------------------------------------

        if (
            normalizedSQL.includes(
                'RETURNING *'
            )
        ) {

            const [
                notificationId,
                organizationId,
                memberId
            ] = params;


            if (
                notificationId === NOTIFICATION_ID &&
                organizationId === ORGANIZATION_A &&
                memberId === MEMBER_A
            ) {

                return {
                    rows: [
                        {
                            id: NOTIFICATION_ID,

                            organization_id:
                                ORGANIZATION_A,

                            recipient_member_id:
                                MEMBER_A,

                            read_at:
                                '2026-12-08T10:30:00.000Z'
                        }
                    ],

                    rowCount: 1
                };

            }


            return {
                rows: [],
                rowCount: 0
            };

        }


        // ---------------------------------------------
        // MARK ALL NOTIFICATIONS AS READ
        // ---------------------------------------------

        if (
            normalizedSQL.includes(
                'RETURNING id'
            )
        ) {

            return {
                rows: [
                    {
                        id: NOTIFICATION_ID
                    },

                    {
                        id:
                            '77777777-7777-4777-8777-777777777777'
                    }
                ],

                rowCount: 2
            };

        }


        throw new Error(
            `Unexpected database query: ${normalizedSQL}`
        );

    }

};


// =====================================================
// REAL NOTIFICATION SERVICE
// =====================================================

const notificationService =
    createTicketNotificationService({

        dbPool: mockDatabase

    });


// =====================================================
// REAL NOTIFICATION CONTROLLER
// =====================================================

const notificationController =
    createTicketNotificationController({

        listNotificationsFn:
            notificationService.listNotifications,

        getUnreadCountFn:
            notificationService.getUnreadCount,

        markNotificationAsReadFn:
            notificationService.markNotificationAsRead,

        markAllNotificationsAsReadFn:
            notificationService.markAllNotificationsAsRead

    });


// =====================================================
// MOCK AUTHENTICATION MIDDLEWARE
// =====================================================

const authenticateTestUser = (
    req,
    res,
    next
) => {

    const authorization =
        req.headers.authorization;


    if (!authorization) {

        return res.status(401).json({

            success: false,

            message: 'Authentication required.'

        });

    }


    const token =
        authorization.replace('Bearer ', '');


    const users = {

        'user-a': {
            userId: 'user-a'
        },

        'user-b': {
            userId: 'user-b'
        },

        'user-c': {
            userId: 'user-c'
        }

    };


    const user = users[token];


    if (!user) {

        return res.status(401).json({

            success: false,

            message: 'Invalid authentication token.'

        });

    }


    req.auth = user;

    return next();

};


// =====================================================
// REAL ORGANIZATION MIDDLEWARE WITH TEST RESOLVER
// =====================================================

const resolveTestMembership = async (
    userId,
    organizationId
) => {

    if (
        userId === 'user-a' &&
        organizationId === ORGANIZATION_A
    ) {

        return {

            id: MEMBER_A,

            organization_id:
                ORGANIZATION_A,

            role: 'owner'

        };

    }


    if (
        userId === 'user-b' &&
        organizationId === ORGANIZATION_B
    ) {

        return {

            id: MEMBER_B,

            organization_id:
                ORGANIZATION_B,

            role: 'admin'

        };

    }


    if (
        userId === 'user-c' &&
        organizationId === ORGANIZATION_A
    ) {

        return {

            id:
                '99999999-9999-4999-8999-999999999999',

            organization_id:
                ORGANIZATION_A,

            role: 'customer'

        };

    }


    return null;

};


const requireTestOrganization =
    createRequireOrganization(
        resolveTestMembership
    );


// =====================================================
// EXPRESS APPLICATION
// =====================================================

const app = express();

app.use(express.json());


const ticketRouter = createTicketRouter({

    authenticateUserMiddleware:
        authenticateTestUser,

    requireOrganizationMiddleware:
        requireTestOrganization,

    ticketNotificationControllerFn:
        notificationController

});


app.use(
    '/api/v1/tickets',
    ticketRouter
);


app.use((err, req, res, next) => {

    const statusCode =
        err.statusCode || 500;

    res.status(statusCode).json({

        success: false,

        message: err.message

    });

});


// =====================================================
// HTTP TEST SERVER
// =====================================================

const server = createServer(app);

let baseURL = '';


before(async () => {

    await new Promise((resolve, reject) => {

        server.once('error', reject);

        server.listen(0, '127.0.0.1', resolve);

    });


    const address =
        server.address();

    baseURL =
        `http://127.0.0.1:${address.port}`;

});


after(async () => {

    await new Promise((resolve, reject) => {

        server.close((error) => {

            if (error) {
                reject(error);
                return;
            }

            resolve();

        });

    });

});


// =====================================================
// HTTP REQUEST HELPER
// =====================================================

const request = async ({
    method = 'GET',
    path,
    token = 'user-a',
    organizationId = ORGANIZATION_A
}) => {

    const response = await fetch(
        `${baseURL}${path}`,
        {

            method,

            headers: {

                Authorization:
                    token
                        ? `Bearer ${token}`
                        : '',

                'x-organization-id':
                    organizationId,

                'Content-Type':
                    'application/json'

            }

        }
    );


    const body =
        await response.json();


    return {

        status: response.status,

        body

    };

};


// =====================================================
// TEST 1: COMPLETE NOTIFICATION LIST FLOW
// =====================================================

test(
    'Phase 7 E2E: authenticated organization member can list notifications',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            path: '/api/v1/tickets/notifications'

        });


        assert.equal(
            response.status,
            200
        );


        assert.equal(
            response.body.success,
            true
        );


        assert.equal(
            response.body.data.notifications.length,
            2
        );


        assert.equal(
            response.body.data.pagination.total,
            2
        );


        assert.equal(
            databaseCalls.length,
            2
        );


        assert.equal(
            databaseCalls[0].params[0],
            ORGANIZATION_A
        );


        assert.equal(
            databaseCalls[0].params[1],
            MEMBER_A
        );

    }
);


// =====================================================
// TEST 2: UNREAD NOTIFICATION FILTER
// =====================================================

test(
    'Phase 7 E2E: unread notification filter reaches database query',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            path:
                '/api/v1/tickets/notifications?unreadOnly=true'

        });


        assert.equal(
            response.status,
            200
        );


        assert.ok(
            databaseCalls.some(
                call =>
                    call.sql.includes(
                        'AND read_at IS NULL'
                    )
            )
        );

    }
);


// =====================================================
// TEST 3: UNREAD COUNT
// =====================================================

test(
    'Phase 7 E2E: member can retrieve unread notification count',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            path:
                '/api/v1/tickets/notifications/unread-count'

        });


        assert.equal(
            response.status,
            200
        );


        assert.deepEqual(
            response.body.data,
            {
                unreadCount: 3
            }
        );


        assert.equal(
            databaseCalls.length,
            1
        );


        assert.equal(
            databaseCalls[0].params[0],
            ORGANIZATION_A
        );


        assert.equal(
            databaseCalls[0].params[1],
            MEMBER_A
        );

    }
);


// =====================================================
// TEST 4: MARK SINGLE NOTIFICATION AS READ
// =====================================================

test(
    'Phase 7 E2E: member can mark an owned notification as read',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            method: 'PATCH',

            path:
                `/api/v1/tickets/notifications/${NOTIFICATION_ID}/read`

        });


        assert.equal(
            response.status,
            200
        );


        assert.equal(
            response.body.success,
            true
        );


        assert.equal(
            response.body.data.id,
            NOTIFICATION_ID
        );


        assert.ok(
            response.body.data.read_at
        );


        assert.equal(
            databaseCalls.length,
            1
        );

    }
);


// =====================================================
// TEST 5: MARK ALL NOTIFICATIONS AS READ
// =====================================================

test(
    'Phase 7 E2E: member can mark all owned notifications as read',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            method: 'PATCH',

            path:
                '/api/v1/tickets/notifications/read-all'

        });


        assert.equal(
            response.status,
            200
        );


        assert.equal(
            response.body.success,
            true
        );


        assert.equal(
            response.body.data.updatedCount,
            2
        );


        assert.equal(
            databaseCalls.length,
            1
        );


        assert.equal(
            databaseCalls[0].params[0],
            ORGANIZATION_A
        );


        assert.equal(
            databaseCalls[0].params[1],
            MEMBER_A
        );

    }
);


// =====================================================
// TEST 6: AUTHENTICATION ENFORCEMENT
// =====================================================

test(
    'Phase 7 E2E: unauthenticated users cannot access notifications',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            path:
                '/api/v1/tickets/notifications',

            token: null

        });


        assert.equal(
            response.status,
            401
        );


        assert.equal(
            response.body.success,
            false
        );


        assert.equal(
            databaseCalls.length,
            0
        );

    }
);


// =====================================================
// TEST 7: ORGANIZATION ISOLATION
// =====================================================

test(
    'Phase 7 E2E: organization member cannot access another organization',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            path:
                '/api/v1/tickets/notifications',

            token: 'user-a',

            organizationId: ORGANIZATION_B

        });


        assert.equal(
            response.status,
            403
        );


        assert.equal(
            response.body.success,
            false
        );


        assert.equal(
            databaseCalls.length,
            0
        );

    }
);


// =====================================================
// TEST 8: ROLE AUTHORIZATION
// =====================================================

test(
    'Phase 7 E2E: unauthorized organization role cannot access notifications',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            path:
                '/api/v1/tickets/notifications',

            token: 'user-c'

        });


        assert.equal(
            response.status,
            403
        );


        assert.equal(
            response.body.success,
            false
        );


        assert.equal(
            databaseCalls.length,
            0
        );

    }
);


// =====================================================
// TEST 9: INVALID NOTIFICATION ID
// =====================================================

test(
    'Phase 7 E2E: invalid notification ID is rejected',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            method: 'PATCH',

            path:
                '/api/v1/tickets/notifications/invalid/read'

        });


        assert.equal(
            response.status,
            400
        );


        assert.equal(
            response.body.success,
            false
        );


        assert.equal(
            databaseCalls.length,
            0
        );

    }
);


// =====================================================
// TEST 10: CROSS-MEMBER NOTIFICATION PROTECTION
// =====================================================

test(
    'Phase 7 E2E: notification cannot be marked read by another member',
    async () => {

        databaseCalls.length = 0;


        const response = await request({

            method: 'PATCH',

            path:
                `/api/v1/tickets/notifications/${NOTIFICATION_ID}/read`,

            token: 'user-b',

            organizationId: ORGANIZATION_B

        });


        assert.equal(
            response.status,
            404
        );


        assert.equal(
            response.body.success,
            false
        );


        assert.equal(
            response.body.message,
            'Notification not found.'
        );

    }
);