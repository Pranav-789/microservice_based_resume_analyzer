import crypto from "node:crypto";
import { Request, Response } from "express";
import { db } from "../prisma/db";
import { PAYMENT_QUEUES } from "../config/eventContracts";

class WebhookValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "WebhookValidationError";
    }
}

export async function handlePaymentWebhook(req: Request, res: Response) {
    try {
        const signature = req.header("x-razorpay-signature");
        const rawBody = req.body as Buffer;
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

        if (!webhookSecret) {
            console.error("RAZORPAY_WEBHOOK_SECRET is not defined");
            return res.status(500).json({ message: "Webhook configuration error" });
        }

        if (!signature || !Buffer.isBuffer(rawBody)) {
            return res.status(400).json({ message: "Invalid webhook request" });
        }

        const expected = crypto
            .createHmac("sha256", webhookSecret)
            .update(rawBody)
            .digest("hex");

        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expected);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
            return res.status(401).json({ message: "Invalid webhook signature" });
        }

        const event = JSON.parse(rawBody.toString("utf-8"));
        const eventName = event.event as string | undefined;

        if (
            eventName !== "payment.captured" &&
            eventName !== "payment.failed" &&
            eventName !== "refund.processed"
        ) {
            return res.status(200).json({ received: true });
        }

        const paymentEntity = event.payload?.payment?.entity;
        const refundEntity = event.payload?.refund?.entity;
        const providerOrderId = paymentEntity?.order_id as string | undefined;
        const providerPaymentId = (paymentEntity?.id ?? refundEntity?.payment_id) as string | undefined;

        if (!providerOrderId && !providerPaymentId) {
            return res.status(400).json({ message: "Missing payment identifiers in webhook" });
        }

        await db.transaction(async (tx) => {
            const payment = providerOrderId
                ? await tx.orm.public.Payment.where({ providerOrderId }).first()
                : await tx.orm.public.Payment.where({ providerPaymentId: providerPaymentId! }).first();

            if (!payment) {
                console.warn(
                    `Webhook ${eventName} ignored: payment not found (order=${providerOrderId ?? "n/a"}, payment=${providerPaymentId ?? "n/a"})`
                );
                return;
            }

            if (eventName === "payment.captured") {
                if (payment.status === "SUCCESS") {
                    return;
                }

                if (
                    paymentEntity?.amount !== payment.amount ||
                    paymentEntity?.currency !== payment.currency ||
                    paymentEntity?.status !== "captured"
                ) {
                    throw new WebhookValidationError(
                        `Payment capture mismatch for order ${payment.providerOrderId}`
                    );
                }

                await tx.orm.public.Payment
                    .where({ id: payment.id })
                    .update({
                        status: "SUCCESS",
                        providerPaymentId: providerPaymentId ?? null,
                    });

                await tx.orm.public.OutboxEvent.create({
                    eventType: PAYMENT_QUEUES.PAYMENT_SUCCESSFUL,
                    payload: {
                        eventId: crypto.randomUUID(),
                        paymentId: payment.id,
                        upgradeId: payment.upgradeId,
                        userId: payment.userId,
                        planType: "PLUS",
                        amount: payment.amount,
                        currency: payment.currency,
                        paidAt: new Date().toISOString(),
                    },
                });
                return;
            }

            if (eventName === "payment.failed") {
                if (payment.status === "SUCCESS" || payment.status === "FAILED") {
                    return;
                }

                await tx.orm.public.Payment
                    .where({ id: payment.id })
                    .update({
                        status: "FAILED",
                        providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
                    });

                await tx.orm.public.OutboxEvent.create({
                    eventType: PAYMENT_QUEUES.PAYMENT_FAILED,
                    payload: {
                        eventId: crypto.randomUUID(),
                        paymentId: payment.id,
                        upgradeId: payment.upgradeId,
                        userId: payment.userId,
                        reason: typeof paymentEntity?.error_description === "string"
                            ? paymentEntity.error_description
                            : "Payment failed",
                        failedAt: new Date().toISOString(),
                    },
                });
                return;
            }

            // refund.processed
            if (payment.status === "FAILED") {
                return;
            }

            await tx.orm.public.Payment
                .where({ id: payment.id })
                .update({
                    status: "FAILED",
                });

            await tx.orm.public.OutboxEvent.create({
                eventType: PAYMENT_QUEUES.PAYMENT_REFUNDED,
                payload: {
                    eventId: crypto.randomUUID(),
                    paymentId: payment.id,
                    upgradeId: payment.upgradeId,
                    userId: payment.userId,
                    refundedAt: new Date().toISOString(),
                },
            });
        });

        return res.status(200).json({ received: true });
    } catch (error) {
        if (error instanceof WebhookValidationError) {
            console.error("Webhook validation error:", error.message);
            return res.status(400).json({ message: error.message });
        }
        console.error("Webhook error:", error);
        return res.status(500).json({ message: "Webhook processing failed" });
    }
}
