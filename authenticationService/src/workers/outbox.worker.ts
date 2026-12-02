import { db } from "../prisma/db";
import { publishUserCreated } from "../events/publisher";
import { UserCreatedEvent } from "../config/eventContracts";

// switch queries to skip locked if upgrading to multiple instance architecture

const POLL_INTERVAL_MS = 3000;
const BATCH_SIZE = 20;

let pollTimer: ReturnType<typeof setInterval> | null = null;
let isPolling = false;

async function processOutboxBatch(): Promise<void> {
    if (isPolling) return;
    isPolling = true;

    try {
        const now = new Date();
        const events = await db.orm.public.OutboxEvent
            .where({ status: "PENDING" })
            .where((e) => e.nextRetryAt.lte(now))
            .orderBy((e) => e.createdAt.asc())
            .limit(BATCH_SIZE)
            .all();

        for (const event of events) {
            try {
                if (event.eventType === "user.created") {
                    await publishUserCreated(event.payload as unknown as UserCreatedEvent);
                } else {
                    throw new Error(`Unsupported outbox eventType: ${event.eventType}`);
                }

                await db.orm.public.OutboxEvent
                    .where({ id: event.id })
                    .update({
                        status: "PUBLISHED",
                        publishedAt: new Date(),
                        lastError: null,
                    });
            } catch (error) {
                const nextAttempts = event.attempts + 1;
                const isExhausted = nextAttempts >= event.maxAttempts;
                const backoffMs = Math.pow(2, nextAttempts) * 1000; // 2s, 4s, 8s, 16s...

                await db.orm.public.OutboxEvent
                    .where({ id: event.id })
                    .update({
                        attempts: nextAttempts,
                        status: isExhausted ? "FAILED" : "PENDING",
                        nextRetryAt: isExhausted
                            ? event.nextRetryAt
                            : new Date(Date.now() + backoffMs),
                        lastError: error instanceof Error ? error.message : String(error),
                    });

                console.error(
                    `Outbox event ${event.id} (${event.eventType}) failed (attempt ${nextAttempts}/${event.maxAttempts}):`,
                    error
                );
            }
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