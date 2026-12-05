import { PLAN_TYPES } from "../constants/plan.constants";

export interface UserCreatedEvent {
    userId: string;
    email: string;
    createdAt: string;
}

export const PAYMENT_QUEUES = {
    PAYMENT_SUCCESSFUL: "payment.successful",
    PAYMENT_FAILED: "payment.failed",
    PAYMENT_REFUNDED: "payment.refunded",
    DLX: "payment.events.dlx",
    PAYMENT_SUCCESSFUL_DLQ: "payment.successful.dlq",
    PAYMENT_FAILED_DLQ: "payment.failed.dlq",
    PAYMENT_REFUNDED_DLQ: "payment.refunded.dlq",
} as const;

export interface PaymentSuccessfulEvent {
    eventId: string;
    paymentId: string;
    upgradeId: string;
    userId: string;
    planType: PLAN_TYPES.PLUS;
    amount: number;
    currency: string;
    paidAt: string;
}

export interface PaymentFailedEvent {
    eventId: string;
    paymentId: string;
    upgradeId: string;
    userId: string;
    reason?: string;
    failedAt: string;
}

export interface PaymentRefundedEvent {
    eventId: string;
    paymentId: string;
    upgradeId: string;
    userId: string;
    refundedAt: string;
}

export interface CreatePaymentOrderRequest {
    upgradeId: string;
    userId: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
}

export interface CreatePaymentOrderResponse {
    paymentId: string;
    providerOrderId: string;
    checkoutDetails: {
        orderId: string;
        amount: number;
        currency: string;
        keyId?: string;
    };
}