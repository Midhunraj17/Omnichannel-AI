import {
    runTicketSlaMonitor
} from './ticket-sla-monitor.service.js';

const DEFAULT_INTERVAL = 60_000;

export const startTicketSlaMonitor = ({

    intervalMs = Number(
        process.env.SLA_MONITOR_INTERVAL_MS
    ) || DEFAULT_INTERVAL,

    runFn = runTicketSlaMonitor

} = {}) => {

    let running = false;

    const execute = async () => {

        if (running) {
            return;
        }

        running = true;

        try {

            const result = await runFn();

            console.log(
                '[SLA MONITOR]',
                JSON.stringify(result)
            );

        } catch (error) {

            console.error(
                '[SLA MONITOR ERROR]',
                error.message
            );

        } finally {

            running = false;

        }

    };

    // Initial execution
    void execute();

    const timer = setInterval(
        execute,
        intervalMs
    );

    return {

        stop() {
            clearInterval(timer);
        }

    };

};