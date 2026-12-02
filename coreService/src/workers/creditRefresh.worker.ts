import { refreshDailyCredits } from "../services/subscription.service";

let timeoutId: NodeJS.Timeout | null = null;
let isRunning = false;
let isStopped = true;

function getMsUntilNextMidnight(): number {
    const now = new Date();
    const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        0,
        0
    );
    return nextMidnight.getTime() - now.getTime();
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

function scheduleNextMidnightRun(): void {
    if (isStopped) return;

    const delayMs = getMsUntilNextMidnight();
    timeoutId = setTimeout(async () => {
        timeoutId = null;
        await runRefresh();
        scheduleNextMidnightRun();
    }, delayMs);
}

export function startCreditRefreshWorker(): void {
    if (!isStopped) return;
    isStopped = false;
    scheduleNextMidnightRun();
}

export function stopCreditRefreshWorker(): void {
    isStopped = true;
    if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
    }
}