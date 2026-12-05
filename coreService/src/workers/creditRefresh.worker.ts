import { refreshDailyCredits } from "../services/subscription.service";

let timeoutId: NodeJS.Timeout | null = null;
let isRunning = false;
let isStopped = true;

function getMsUntilNextUtcMidnight(): number {
    const now = new Date();
    const nextUtcMidnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        0,
        0,
        0,
        0
    );
    return nextUtcMidnight - now.getTime();
}

async function runRefresh() {
    if (isRunning) return;
    isRunning = true;

    try {
        const result = await refreshDailyCredits();
        if (result.downgradedCount > 0 || result.refreshedCount > 0) {
            console.log(
                `Credit refresh complete: ${result.refreshedCount} refreshed, ${result.downgradedCount} downgraded`
            );
        }
    } catch (error) {
        console.error("Daily credit refresh failed:", error);
    } finally {
        isRunning = false;
    }
}

function scheduleNextUtcMidnightRun(): void {
    if (isStopped) return;

    const delayMs = getMsUntilNextUtcMidnight();
    timeoutId = setTimeout(async () => {
        timeoutId = null;
        await runRefresh();
        scheduleNextUtcMidnightRun();
    }, delayMs);
}

export function startCreditRefreshWorker(): void {
    if (!isStopped) return;
    isStopped = false;
    void runRefresh();
    scheduleNextUtcMidnightRun();
}

export function stopCreditRefreshWorker(): void {
    isStopped = true;
    if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
    }
}
