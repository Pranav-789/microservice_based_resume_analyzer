import { Request, Response } from "express";
import { db } from "../prisma/db"
import { createDefaultSubscription } from "../services/subscription.service";
import crypto from "node:crypto";
import { PLAN_CONFIG } from "../constants/plan.constants";
import { CreatePaymentOrderResponse } from "../config/eventContracts";

const PLUS_PRICE_PAISE = PLAN_CONFIG.PLUS.costINR * 100;

export async function me(req: Request, res: Response) {
    const id = req.user?.userId;
    if(!id){
        return res.status(401).json({
            message: "Unauthorized request"
        });
    }
    try {
        let sub = await db.orm.public.Subscription.where({userId: id}).first();

        if(!sub){
            sub = await createDefaultSubscription(id);
        }

        return res.status(200).json({
           planType: sub.planType,
           currentCredits: sub.currentCredits,
           planExpiry: sub.expireAt
        });
    } catch (error) {
        console.error("Get subscription error:", error);
        return res.status(500).json({
            error: "Internal server error",
        });
    }
}

export async function upgradeToPlus(req: Request, res: Response){const userId = req.user?.userId;
    if(!userId){
        return res.status(401).json({
            message: "Unauthorized request"
        });
    }

    try{
        const sub = await db.orm.public.Subscription.where({userId}).first();

        if(sub && sub.planType === "PLUS" && sub.expireAt && sub.expireAt > new Date()){
            return res.status(409).json({
                message: "User already has an active PLUS plan"
            });
        }

        let upgrade = await db.orm.public.SubscriptionUpgrade
            .where({ userId })
            .where((u) => u.status.in(["INITIATED", "PAYMENT_PENDING"]))
            .first();

        if (!upgrade) {
            const idempotencyKey = crypto.randomUUID();
            try {
                upgrade = await db.orm.public.SubscriptionUpgrade.create({
                    userId,
                    targetPlan: "PLUS",
                    status: "INITIATED",
                    idempotencyKey,
                });
            } catch (err: unknown) {
                const sqlState = (err as { sqlState?: string })?.sqlState;
                const causeCode = (err as { cause?: { code?: string } })?.cause?.code;
                if (sqlState === "23505" || causeCode === "23505") {
                    upgrade = await db.orm.public.SubscriptionUpgrade
                        .where({ userId })
                        .where((u) => u.status.in(["INITIATED", "PAYMENT_PENDING"]))
                        .first();
                }
                if (!upgrade) throw err;
            }
        }

        const paymentRes = await fetch(`${process.env.PAYMENT_SERVICE_URL}/internal/payments/orders`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-internal-secret": process.env.INTERNAL_API_SECRET!,
            },
            body: JSON.stringify({
                upgradeId: upgrade.id,
                userId,
                amount: PLUS_PRICE_PAISE,
                currency: "INR",
                idempotencyKey: upgrade.idempotencyKey,
            }),
            signal: AbortSignal.timeout(10_000),
        });

        if (!paymentRes.ok) {
            await db.orm.public.SubscriptionUpgrade
                .where({ id: upgrade.id })
                .update({ status: "FAILED" });
            return res.status(502).json({ message: "Failed to initiate payment order" });
        }

        const orderData = (await paymentRes.json()) as CreatePaymentOrderResponse;

        await db.orm.public.SubscriptionUpgrade.where({id: upgrade.id}).update({
            paymentId: orderData.paymentId,
            status: "PAYMENT_PENDING"
        });

        return res.status(201).json({
            upgradeId: upgrade.id,
            paymentId: orderData.paymentId,
            checkoutDetails: orderData.checkoutDetails
        });
    } catch(error){
        console.error("Upgrade error:", error);
        return res.status(500).json({
            error: "Internal server error",
        });
    }
    
}