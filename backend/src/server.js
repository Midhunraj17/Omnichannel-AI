import app from './app.js';

import { env } from './config/env.js';

import {
    startTicketSlaMonitor
} from './services/ticket-sla-monitor.scheduler.js';

const server = app.listen(env.port, () => {

    console.log(`

    ===================================
       OMNICHANNEL AI BACKEND
    ===================================
       Status : Running
       Port   : ${env.port}
       Mode   : ${env.nodeEnv}
    ===================================

    `);

});

// =====================================================
// START AUTOMATED SLA MONITOR
// =====================================================

const slaMonitor = startTicketSlaMonitor({

    intervalMs:
        Number(process.env.SLA_MONITOR_INTERVAL_MS)
        || 60_000

});

// =====================================================
// GRACEFUL SHUTDOWN
// =====================================================

const shutdown = (signal) => {

    console.log(
        `${signal} received. Closing server...`
    );

    slaMonitor.stop();

    server.close(() => {

        console.log(
            'Server closed successfully.'
        );

        process.exit(0);

    });

};

process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('SIGINT', () => shutdown('SIGINT'));