import { db } from "../prisma/db";
import { PAYMENT_QUEUES } from "../config/eventContracts";
import { publishPaymentEvent } from "../events/publisher";

const POLL_INTERVAL_MS = 3000;
const BATCH_SIZE = 10;
const MAX_BACKOFF_MS = 5 * 60 * 1000; // 5 minutes
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PRUNE_EVERY_N_TICKS = 100;

let intervalId: NodeJS.Timeout | null = null;
let isPolling = false;
let activeBatchPromise: Promise<void> | null = null;
let tickCount = 0;

async function pruneOldPublishedEvents(): Promise<void> {
    const cutoff = new Date(Date.now() - RETENTION_MS);
    await db.orm.public.OutboxEvent
        .where({ status: "PUBLISHED" })
        .where((e) => e.publishedAt.lt(cutoff))
        .delete();
}

async function runBatch(): Promise<void> {
    try {
        const now = new Date();

        await db.transaction(async (tx) => {
            const dueEvents = await tx.orm.public.OutboxEvent
                .where({ status: "PENDING" })
                .where((e) => e.nextRetryAt.lte(now))
                .orderBy((e) => e.createdAt.asc())
                .limit(BATCH_SIZE)
                .forUpdate({ skipLocked: true })
                .all();

            for (const event of dueEvents) {
                try {
                    if (
                        event.eventType === PAYMENT_QUEUES.PAYMENT_SUCCESSFUL ||
                        event.eventType === PAYMENT_QUEUES.PAYMENT_FAILED ||
                        event.eventType === PAYMENT_QUEUES.PAYMENT_REFUNDED
                    ) {
                        await publishPaymentEvent(event.eventType, event.payload);
                    } else {
                        throw new Error(`Unsupported outbox eventType: ${event.eventType}`);
                    }

                    await tx.orm.public.OutboxEvent
                        .where({ id: event.id })
                        .update({
                            status: "PUBLISHED",
                            publishedAt: new Date(),
                            lastError: null,
                        });
                } catch (error) {
                    const nextAttempts = event.attempts + 1;
                    const backoffMs = Math.min(Math.pow(2, nextAttempts) * 1000, MAX_BACKOFF_MS);

                    await tx.orm.public.OutboxEvent
                        .where({ id: event.id })
                        .update({
                            attempts: nextAttempts,
                            status: "PENDING",
                            nextRetryAt: new Date(Date.now() + backoffMs),
                            lastError: error instanceof Error ? error.message : String(error),
                        });

                    console.error(
                        `Outbox event ${event.id} (${event.eventType}) failed (attempt ${nextAttempts}):`,
                        error
                    );
                }
            }
        });

        tickCount++;
        if (tickCount >= PRUNE_EVERY_N_TICKS) {
            tickCount = 0;
            await pruneOldPublishedEvents();
        }
    } catch (error) {
        console.error("Outbox worker poll error:", error);
    } finally {
        isPolling = false;
        activeBatchPromise = null;
    }
}

function processOutboxBatch(): void {
    if (isPolling) return;
    isPolling = true;
    activeBatchPromise = runBatch();
}

export function startOutboxWorker(): void {
    if (intervalId) return;
    processOutboxBatch();
    intervalId = setInterval(() => processOutboxBatch(), POLL_INTERVAL_MS);
}

export async function stopOutboxWorker(): Promise<void> {
    if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
    }
    if (activeBatchPromise) {
        await activeBatchPromise;
    }
}
