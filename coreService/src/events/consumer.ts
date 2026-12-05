import amqp, { ConsumeMessage } from "amqplib";
import {
    PAYMENT_QUEUES,
    PaymentFailedEvent,
    PaymentRefundedEvent,
    PaymentSuccessfulEvent,
    UserCreatedEvent,
} from "../config/eventContracts";
import {
    activatePlusSubscription,
    createDefaultSubscription,
    handlePaymentFailed,
    handlePaymentRefunded,
} from "../services/subscription.service";

const QUEUE_NAME = "user.created";
const DLX_NAME = "user.events.dlx";
const DLQ_NAME = "user.created.dlq";

const RETRY_TTL_MS = 10_000;
const MAX_RETRIES = 5;

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;
type AmqpChannel = Awaited<ReturnType<AmqpConnection["createChannel"]>>;

let connection: AmqpConnection | null = null;
let channel: AmqpChannel | null = null;

function parseUserCreatedEvent(msg: ConsumeMessage): UserCreatedEvent | null {
    try {
        const parsed = JSON.parse(msg.content.toString("utf-8")) as Partial<UserCreatedEvent>;
        if (!parsed || typeof parsed.userId !== "string" || !parsed.userId.trim()) {
            return null;
        }
        return parsed as UserCreatedEvent;
    } catch {
        return null;
    }
}

function parsePaymentSuccessfulEvent(msg: ConsumeMessage): PaymentSuccessfulEvent | null {
    try {
        const parsed = JSON.parse(msg.content.toString("utf-8")) as Partial<PaymentSuccessfulEvent>;
        if (
            !parsed ||
            typeof parsed.eventId !== "string" ||
            typeof parsed.paymentId !== "string" ||
            typeof parsed.upgradeId !== "string" ||
            typeof parsed.userId !== "string"
        ) {
            return null;
        }
        return parsed as PaymentSuccessfulEvent;
    } catch {
        return null;
    }
}

function parsePaymentLifecycleEvent<T extends { eventId?: string; paymentId?: string; upgradeId?: string; userId?: string }>(
    msg: ConsumeMessage
): T | null {
    try {
        const parsed = JSON.parse(msg.content.toString("utf-8")) as Partial<T>;
        if (
            !parsed ||
            typeof parsed.eventId !== "string" ||
            typeof parsed.paymentId !== "string" ||
            typeof parsed.upgradeId !== "string" ||
            typeof parsed.userId !== "string"
        ) {
            return null;
        }
        return parsed as T;
    } catch {
        return null;
    }
}

async function setupQueueTopology(
    ch: AmqpChannel,
    queueName: string,
    dlxName: string,
    dlqName: string
): Promise<string> {
    const retryQueue = `${queueName}.retry`;

    await ch.assertExchange(dlxName, "direct", { durable: true });
    await ch.assertQueue(dlqName, { durable: true });
    await ch.bindQueue(dlqName, dlxName, dlqName);

    await ch.assertQueue(queueName, {
        durable: true,
        deadLetterExchange: dlxName,
        deadLetterRoutingKey: dlqName,
    });

    await ch.assertQueue(retryQueue, {
        durable: true,
        messageTtl: RETRY_TTL_MS,
        deadLetterExchange: "",
        deadLetterRoutingKey: queueName,
    });

    return retryQueue;
}

function retryOrDeadLetter(ch: AmqpChannel, msg: ConsumeMessage, retryQueue: string, label: string, err: unknown) {
    const rawCount = msg.properties.headers?.["x-retry-count"];
    const retryCount = typeof rawCount === "number" ? rawCount : 0;

    if (retryCount < MAX_RETRIES) {
        console.warn(`${label} failed (retry ${retryCount + 1}/${MAX_RETRIES}):`, err);
        ch.sendToQueue(retryQueue, msg.content, {
            persistent: true,
            contentType: msg.properties.contentType ?? "application/json",
            headers: {
                ...(msg.properties.headers ?? {}),
                "x-retry-count": retryCount + 1,
            },
        });
        ch.ack(msg);
        return;
    }

    console.error(`${label} exceeded ${MAX_RETRIES} retries, routing to DLQ:`, err);
    ch.nack(msg, false, false);
}

export async function startConsumer(): Promise<void> {
    const rabbitmqUrl = process.env.RABBITMQ_URL;
    if (!rabbitmqUrl) {
        throw new Error("RABBITMQ_URL is not defined");
    }

    const conn = await amqp.connect(rabbitmqUrl);
    conn.on("error", (err) => console.error("RabbitMQ connection error:", err));
    conn.on("close", () => {
        connection = null;
        channel = null;
    });

    const ch = await conn.createChannel();
    ch.on("close", () => {
        channel = null;
    });

    const userCreatedRetry = await setupQueueTopology(ch, QUEUE_NAME, DLX_NAME, DLQ_NAME);
    const paymentSuccessRetry = await setupQueueTopology(
        ch,
        PAYMENT_QUEUES.PAYMENT_SUCCESSFUL,
        PAYMENT_QUEUES.DLX,
        PAYMENT_QUEUES.PAYMENT_SUCCESSFUL_DLQ
    );
    const paymentFailedRetry = await setupQueueTopology(
        ch,
        PAYMENT_QUEUES.PAYMENT_FAILED,
        PAYMENT_QUEUES.DLX,
        PAYMENT_QUEUES.PAYMENT_FAILED_DLQ
    );
    const paymentRefundedRetry = await setupQueueTopology(
        ch,
        PAYMENT_QUEUES.PAYMENT_REFUNDED,
        PAYMENT_QUEUES.DLX,
        PAYMENT_QUEUES.PAYMENT_REFUNDED_DLQ
    );

    await ch.prefetch(10);

    await ch.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return;
        const payload = parseUserCreatedEvent(msg);
        if (!payload) {
            console.error("Malformed user.created message, routing to DLQ");
            ch.nack(msg, false, false);
            return;
        }
        try {
            await createDefaultSubscription(payload.userId);
            ch.ack(msg);
        } catch (error) {
            retryOrDeadLetter(ch, msg, userCreatedRetry, "user.created", error);
        }
    });

    await ch.consume(PAYMENT_QUEUES.PAYMENT_SUCCESSFUL, async (msg) => {
        if (!msg) return;
        const payload = parsePaymentSuccessfulEvent(msg);
        if (!payload) {
            console.error("Malformed payment.successful message, routing to DLQ");
            ch.nack(msg, false, false);
            return;
        }
        try {
            await activatePlusSubscription(payload);
            ch.ack(msg);
        } catch (error) {
            retryOrDeadLetter(ch, msg, paymentSuccessRetry, "payment.successful", error);
        }
    });

    await ch.consume(PAYMENT_QUEUES.PAYMENT_FAILED, async (msg) => {
        if (!msg) return;
        const payload = parsePaymentLifecycleEvent<PaymentFailedEvent>(msg);
        if (!payload) {
            console.error("Malformed payment.failed message, routing to DLQ");
            ch.nack(msg, false, false);
            return;
        }
        try {
            await handlePaymentFailed(payload);
            ch.ack(msg);
        } catch (error) {
            retryOrDeadLetter(ch, msg, paymentFailedRetry, "payment.failed", error);
        }
    });

    await ch.consume(PAYMENT_QUEUES.PAYMENT_REFUNDED, async (msg) => {
        if (!msg) return;
        const payload = parsePaymentLifecycleEvent<PaymentRefundedEvent>(msg);
        if (!payload) {
            console.error("Malformed payment.refunded message, routing to DLQ");
            ch.nack(msg, false, false);
            return;
        }
        try {
            await handlePaymentRefunded(payload);
            ch.ack(msg);
        } catch (error) {
            retryOrDeadLetter(ch, msg, paymentRefundedRetry, "payment.refunded", error);
        }
    });

    connection = conn;
    channel = ch;
    console.log("RabbitMQ consumer listening on", QUEUE_NAME, "and payment event queues");
}

export async function closeConsumer(): Promise<void> {
    await channel?.close();
    await connection?.close();
    channel = null;
    connection = null;
}
