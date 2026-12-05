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
    planType: "PLUS";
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
