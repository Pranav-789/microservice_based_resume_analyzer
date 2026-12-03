import { db } from "../prisma/db";
import { PLAN_CONFIG } from "../constants/plan.constants";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
    const now = new Date();
    let downgradedCount = 0;
    let refreshedCount = 0;

    // 1. Downgrade expired PLUS subscriptions to FREE (resetting credits to FREE limit)
    const plusSubscriptions = await db.orm.public.Subscription
        .where({ planType: "PLUS" })
        .all();

    for (const sub of plusSubscriptions) {
        if (sub.expireAt && sub.expireAt <= now) {
            await db.orm.public.Subscription
                .where({ id: sub.id })
                .update({
                    planType: "FREE",
                    currentCredits: PLAN_CONFIG.FREE.creditLimit,
                    lastRefreshDate: now,
                    expireAt: null,
                });
            downgradedCount++;
        }
    }

    // 2. Reset credits (no rollover) for subscriptions whose refresh interval has elapsed
    const allSubscriptions = await db.orm.public.Subscription.all();

    for (const sub of allSubscriptions) {
        const config = PLAN_CONFIG[sub.planType];
        const cutoff = new Date(now.getTime() - config.refreshIntervalDays * MS_PER_DAY);

        if (sub.lastRefreshDate <= cutoff) {
            await db.orm.public.Subscription
                .where({ id: sub.id })
                .update({
                    currentCredits: config.creditLimit,
                    lastRefreshDate: now,
                });
            refreshedCount++;
        }
    }

    return { downgradedCount, refreshedCount };
}