import { Request, Response } from "express";
import { db } from "../prisma/db";
import { razorpay } from "../config/razorpay";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createOrder(req: Request, res: Response) {
    try {
        const { upgradeId, userId, amount, currency, idempotencyKey } = req.body ?? {};

        if (
            typeof upgradeId !== "string" ||
            !UUID_REGEX.test(upgradeId) ||
            typeof userId !== "string" ||
            !UUID_REGEX.test(userId) ||
            typeof idempotencyKey !== "string" ||
            !idempotencyKey.trim() ||
            idempotencyKey.length > 128 ||
            !Number.isInteger(amount) ||
            amount < 100 ||
            currency !== "INR"
        ) {
            return res.status(400).json({
                message: "Invalid order fields: valid UUIDs, currency 'INR', and integer amount >= 100 paise are required",
            });
        }

        const existing = await db.orm.public.Payment.where({idempotencyKey}).first();

        if (existing) {
            return res.status(200).json({
                paymentId: existing.id,
                providerOrderId: existing.providerOrderId,
                checkoutDetails: {
                    orderId: existing.providerOrderId,
                    amount: existing.amount,
                    currency: existing.currency,
                    keyId: process.env.RAZORPAY_KEY_ID!,
                },
            });
        }

        const razorpayOrder = await razorpay.orders.create({
            amount, // in paise
            currency,
            receipt: upgradeId,
            notes: {
                upgradeId,
                userId,
            },
        });

        const payment = await db.orm.public.Payment.create({
            upgradeId,
            userId,
            idempotencyKey,
            provider: "razorpay",
            providerOrderId: razorpayOrder.id,
            amount,
            currency,
            status: "PENDING",
        });

        return res.status(201).json({
            paymentId: payment.id,
            providerOrderId: payment.providerOrderId,
            checkoutDetails: {
                orderId: payment.providerOrderId,
                amount: payment.amount,
                currency: payment.currency,
                keyId: process.env.RAZORPAY_KEY_ID!,
            },
        });
    } catch (error) {
        console.error("Create payment order error:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}