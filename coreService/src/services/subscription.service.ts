import { db } from "../prisma/db";
import { PLAN_CONFIG } from "../constants/plan.constants";
import {
    PaymentFailedEvent,
    PaymentRefundedEvent,
    PaymentSuccessfulEvent,
} from "../config/eventContracts";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PLUS_DURATION_MS = 30 * MS_PER_DAY;

export async function createDefaultSubscription(userId: string) {
    const existing = await db.orm.public.Subscription
        .where({ userId })
        .first();

    if (existing) {
        return existing;
    }

    try {
        return await db.orm.public.Subscription.create({
            userId,
            planType: "FREE",
            currentCredits: PLAN_CONFIG.FREE.creditLimit,
            lastRefreshDate: new Date(),
            expireAt: null,
        });
    } catch (error: unknown) {
        const sqlState = (error as { sqlState?: string })?.sqlState;
        const causeCode = (error as { cause?: { code?: string } })?.cause?.code;

        if (sqlState === "23505" || causeCode === "23505") {
            const created = await db.orm.public.Subscription
                .where({ userId })
                .first();
            if (created) return created;
        }

        throw error;
    }
}

export async function refreshDailyCredits(): Promise<{
    downgradedCount: number;
    refreshedCount: number;
}> {
    const downgradePlan = db.raw.sql`
        UPDATE subscriptions
        SET plan_type = 'FREE',
            current_credits = ${PLAN_CONFIG.FREE.creditLimit},
            last_refresh_date = NOW(),
            expire_at = NULL,
            updated_at = NOW()
        WHERE plan_type = 'PLUS'
          AND expire_at IS NOT NULL
          AND expire_at <= NOW()
    `.affectedCount().build();

    const { affectedRows: downgradedCount } = await db.execute(downgradePlan);

    const refreshPlan = db.raw.sql`
        UPDATE subscriptions
        SET current_credits = CASE
                WHEN plan_type = 'PLUS' THEN ${PLAN_CONFIG.PLUS.creditLimit}
                ELSE ${PLAN_CONFIG.FREE.creditLimit}
            END,
            last_refresh_date = NOW(),
            updated_at = NOW()
        WHERE last_refresh_date < date_trunc('day', NOW() AT TIME ZONE 'UTC')
    `.affectedCount().build();

    const { affectedRows: refreshedCount } = await db.execute(refreshPlan);

    return { downgradedCount, refreshedCount };
}

export async function activatePlusSubscription(event: PaymentSuccessfulEvent): Promise<void> {
    const upgrade = await db.orm.public.SubscriptionUpgrade
        .where({ id: event.upgradeId })
        .first();

    if (!upgrade || upgrade.userId !== event.userId || upgrade.paymentId !== event.paymentId) {
        throw new Error(`Invalid upgrade or payment reference for upgrade ${event.upgradeId}`);
    }

    if (upgrade.status === "ACTIVATED") {
        return;
    }

    if (upgrade.status === "FAILED") {
        throw new Error(`Cannot activate FAILED upgrade ${event.upgradeId}`);
    }

    await db.transaction(async (tx) => {
        const alreadyProcessed = await tx.orm.public.ProcessedEvent
            .where({ eventId: event.eventId })
            .first();

        if (alreadyProcessed) {
            return;
        }

        await tx.orm.public.ProcessedEvent.create({
            eventId: event.eventId,
            eventType: "payment.successful",
        });

        const now = new Date();
        const existingSub = await tx.orm.public.Subscription
            .where({ userId: event.userId })
            .first();

        const baseTime =
            existingSub?.planType === "PLUS" && existingSub.expireAt && existingSub.expireAt > now
                ? existingSub.expireAt.getTime()
                : now.getTime();
        const expireAt = new Date(baseTime + PLUS_DURATION_MS);

        if (existingSub) {
            await tx.orm.public.Subscription
                .where({ id: existingSub.id })
                .update({
                    planType: "PLUS",
                    currentCredits: PLAN_CONFIG.PLUS.creditLimit,
                    lastRefreshDate: now,
                    expireAt,
                });
        } else {
            await tx.orm.public.Subscription.create({
                userId: event.userId,
                planType: "PLUS",
                currentCredits: PLAN_CONFIG.PLUS.creditLimit,
                lastRefreshDate: now,
                expireAt,
            });
        }

        await tx.orm.public.SubscriptionUpgrade
            .where({ id: event.upgradeId })
            .update({ status: "ACTIVATED" });
    });
}

export async function handlePaymentFailed(event: PaymentFailedEvent): Promise<void> {
    const upgrade = await db.orm.public.SubscriptionUpgrade
        .where({ id: event.upgradeId })
        .first();

    if (!upgrade || upgrade.userId !== event.userId) {
        throw new Error(`Invalid upgrade reference for failed payment ${event.upgradeId}`);
    }

    await db.transaction(async (tx) => {
        const alreadyProcessed = await tx.orm.public.ProcessedEvent
            .where({ eventId: event.eventId })
            .first();

        if (alreadyProcessed) {
            return;
        }

        await tx.orm.public.ProcessedEvent.create({
            eventId: event.eventId,
            eventType: "payment.failed",
        });

        if (upgrade.status !== "ACTIVATED") {
            await tx.orm.public.SubscriptionUpgrade
                .where({ id: event.upgradeId })
                .update({ status: "FAILED" });
        }
    });
}

export async function handlePaymentRefunded(event: PaymentRefundedEvent): Promise<void> {
    const upgrade = await db.orm.public.SubscriptionUpgrade
        .where({ id: event.upgradeId })
        .first();

    if (!upgrade || upgrade.userId !== event.userId) {
        throw new Error(`Invalid upgrade reference for refunded payment ${event.upgradeId}`);
    }

    await db.transaction(async (tx) => {
        const alreadyProcessed = await tx.orm.public.ProcessedEvent
            .where({ eventId: event.eventId })
            .first();

        if (alreadyProcessed) {
            return;
        }

        await tx.orm.public.ProcessedEvent.create({
            eventId: event.eventId,
            eventType: "payment.refunded",
        });

        await tx.orm.public.SubscriptionUpgrade
            .where({ id: event.upgradeId })
            .update({ status: "FAILED" });

        const now = new Date();
        await tx.orm.public.Subscription
            .where({ userId: event.userId })
            .update({
                planType: "FREE",
                currentCredits: PLAN_CONFIG.FREE.creditLimit,
                lastRefreshDate: now,
                expireAt: null,
            });
    });
}
