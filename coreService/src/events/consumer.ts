import amqp, { ConsumeMessage } from "amqplib";
import { UserCreatedEvent } from "../config/eventContracts";
import { createDefaultSubscription } from "../services/subscription.service";

const QUEUE_NAME = "user.created";
const DLX_NAME = "user.events.dlx";
const DLQ_NAME = "user.created.dlq";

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

    // Set up Dead-Letter Exchange & Queue
    await ch.assertExchange(DLX_NAME, "direct", { durable: true });
    await ch.assertQueue(DLQ_NAME, { durable: true });
    await ch.bindQueue(DLQ_NAME, DLX_NAME, DLQ_NAME);

    // Main queue routes rejected/nack(false, false) messages to the DLQ
    await ch.assertQueue(QUEUE_NAME, {
        durable: true,
        deadLetterExchange: DLX_NAME,
        deadLetterRoutingKey: DLQ_NAME,
    });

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
            console.error("Failed to process user.created, routing to DLQ:", error);
            ch.nack(msg, false, false);
        }
    });

    connection = conn;
    channel = ch;
    console.log("RabbitMQ consumer listening on", QUEUE_NAME);
}

export async function closeConsumer(): Promise<void> {
    await channel?.close();
    await connection?.close();
    channel = null;
    connection = null;
}