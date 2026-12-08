import { pool } from '../config/database.js';

import {
    evaluateAndApplyTicketEscalation
} from './ticket-escalation.service.js';

const DEFAULT_BATCH_SIZE = 50;

// =====================================================
// SERVICE FACTORY
// =====================================================

export const createTicketSlaMonitorService = ({

    dbPool = pool,

    evaluateEscalationFn =
        evaluateAndApplyTicketEscalation,

    batchSize = DEFAULT_BATCH_SIZE

} = {}) => {

    // =================================================
    // 1. FETCH OVERDUE TICKETS
    // =================================================

    const fetchOverdueTickets = async () => {

        const result = await dbPool.query(

            `
                SELECT

                    t.id,

                    t.organization_id,

                    t.status,

                    t.priority,

                    t.created_at,

                    t.first_response_at,

                    t.sla_due_at,

                    t.first_response_sla_hours,

                    t.resolution_sla_hours,

                    (
                        t.first_response_at IS NULL

                        AND t.first_response_sla_hours IS NOT NULL

                        AND NOW() >= (
                            t.created_at +
                            make_interval(
                                hours =>
                                t.first_response_sla_hours
                            )
                        )

                    ) AS first_response_breached,

                    (
                        t.resolution_sla_hours IS NOT NULL

                        AND t.status NOT IN (
                            'resolved',
                            'closed'
                        )

                        AND NOW() >= COALESCE(
                            t.sla_due_at,

                            t.created_at +
                            make_interval(
                                hours =>
                                t.resolution_sla_hours
                            )
                        )

                    ) AS resolution_breached

                FROM public.tickets t

                WHERE t.status NOT IN (
                    'resolved',
                    'closed'
                )

                AND (

                    (
                        t.first_response_at IS NULL

                        AND t.first_response_sla_hours IS NOT NULL

                        AND NOW() >= (
                            t.created_at +
                            make_interval(
                                hours =>
                                t.first_response_sla_hours
                            )
                        )
                    )

                    OR

                    (
                        t.resolution_sla_hours IS NOT NULL

                        AND NOW() >= COALESCE(
                            t.sla_due_at,

                            t.created_at +
                            make_interval(
                                hours =>
                                t.resolution_sla_hours
                            )
                        )
                    )

                )

                ORDER BY t.created_at ASC

                LIMIT $1;
            `,

            [batchSize]

        );

        return result.rows;

    };

    // =================================================
    // 2. CLAIM SLA EVENT
    // =================================================

    const claimSlaEvent = async ({
        ticket,
        breachType
    }) => {

        const result = await dbPool.query(

            `
                INSERT INTO public.ticket_sla_events (

                    organization_id,

                    ticket_id,

                    breach_type,

                    status

                )

                VALUES ($1, $2, $3, 'processing')

                ON CONFLICT (
                    ticket_id,
                    breach_type
                )

                DO UPDATE SET

                    status = 'processing',

                    attempts =
                        ticket_sla_events.attempts + 1,

                    claimed_at = NOW(),

                    last_error = NULL

                WHERE

                    ticket_sla_events.status = 'failed'

                    OR (

                        ticket_sla_events.status =
                            'processing'

                        AND ticket_sla_events.claimed_at
                            < NOW() - INTERVAL '5 minutes'

                    )

                RETURNING id;
            `,

            [
                ticket.organization_id,
                ticket.id,
                breachType
            ]

        );

        return result.rows[0]?.id ?? null;

    };

    // =================================================
    // 3. UPDATE SLA EVENT
    // =================================================

    const updateSlaEvents = async ({
        eventIds,
        status,
        error = null
    }) => {

        if (!eventIds.length) {
            return;
        }

        await dbPool.query(

            `
                UPDATE public.ticket_sla_events

                SET

                    status = $1,

                    completed_at = CASE
                        WHEN $1 = 'completed'
                        THEN NOW()
                        ELSE completed_at
                    END,

                    last_error = $2

                WHERE id = ANY($3::UUID[]);
            `,

            [
                status,
                error,
                eventIds
            ]

        );

    };

    // =================================================
    // 4. PROCESS ONE TICKET
    // =================================================

    const processTicket = async (ticket) => {

        const breachTypes = [];

        if (ticket.first_response_breached) {
            breachTypes.push('first_response');
        }

        if (ticket.resolution_breached) {
            breachTypes.push('resolution');
        }

        const eventIds = [];

        for (const breachType of breachTypes) {

            const eventId = await claimSlaEvent({

                ticket,

                breachType

            });

            if (eventId) {
                eventIds.push(eventId);
            }

        }

        if (!eventIds.length) {

            return {
                ticketId: ticket.id,
                processed: false,
                reason: 'already_processed'
            };

        }

        try {

            // -----------------------------------------
            // EXISTING AI ESCALATION ENGINE
            // -----------------------------------------

            const escalation =
                await evaluateEscalationFn({

                    ticketId: ticket.id,

                    organizationId:
                        ticket.organization_id

                });

            await updateSlaEvents({

                eventIds,

                status: 'completed'

            });

            return {

                ticketId: ticket.id,

                processed: true,

                breachTypes,

                escalation

            };

        } catch (error) {

            await updateSlaEvents({

                eventIds,

                status: 'failed',

                error: error.message

            });

            return {

                ticketId: ticket.id,

                processed: false,

                breachTypes,

                error: error.message

            };

        }

    };

    // =================================================
    // 5. RUN MONITOR
    // =================================================

    const run = async () => {

        const tickets = await fetchOverdueTickets();

        const results = [];

        for (const ticket of tickets) {

            results.push(
                await processTicket(ticket)
            );

        }

        return {

            success: true,

            scanned: tickets.length,

            processed: results.filter(
                item => item.processed
            ).length,

            failed: results.filter(
                item => item.error
            ).length,

            results,

            executedAt: new Date().toISOString()

        };

    };

    return {
        run,
        processTicket,
        fetchOverdueTickets
    };

};

// =====================================================
// PRODUCTION SERVICE
// =====================================================

export const ticketSlaMonitorService =
    createTicketSlaMonitorService();

export const runTicketSlaMonitor =
    ticketSlaMonitorService.run;