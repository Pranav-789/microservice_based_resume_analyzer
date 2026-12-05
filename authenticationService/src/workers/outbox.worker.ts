import { db } from "../prisma/db";
import { publishUserCreated } from "../events/publisher";
import { UserCreatedEvent } from "../config/eventContracts";

// switch queries to skip locked if upgrading to multiple instance architecture

const POLL_INTERVAL_MS = 3000;
const BATCH_SIZE = 20;
const MAX_BACKOFF_MS = 5 * 60 * 1000; // 5 minutes
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PRUNE_EVERY_N_TICKS = 100; // ~every 5 minutes

let pollTimer: ReturnType<typeof setInterval> | null = null;
let isPolling = false;
let tickCount = 0;

async function pruneOldPublishedEvents(): Promise<void> {
    const cutoff = new Date(Date.now() - RETENTION_MS);
    await db.orm.public.OutboxEvent
        .where({ status: "PUBLISHED" })
        .where((e) => e.publishedAt.lt(cutoff))
        .delete();
}

async function processOutboxBatch(): Promise<void> {
    if (isPolling) return;
    isPolling = true;

    try {
        const now = new Date();

        await db.transaction(async (tx) => {
            const events = await tx.orm.public.OutboxEvent
                .where({ status: "PENDING" })
                .where((e) => e.nextRetryAt.lte(now))
                .orderBy((e) => e.createdAt.asc())
                .limit(BATCH_SIZE)
                .forUpdate({ skipLocked: true })
                .all();

            for (const event of events) {
                try {
                    if (event.eventType === "user.created") {
                        await publishUserCreated(event.payload as unknown as UserCreatedEvent);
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
    }
}

export function startOutboxWorker(): void {
    if (pollTimer) return;

    void processOutboxBatch();
    pollTimer = setInterval(() => {
        void processOutboxBatch();
    }, POLL_INTERVAL_MS);

    console.log("Outbox worker started");
}

export function stopOutboxWorker(): void {
    if (!pollTimer) return;

    clearInterval(pollTimer);
    pollTimer = null;
    console.log("Outbox worker stopped");
}