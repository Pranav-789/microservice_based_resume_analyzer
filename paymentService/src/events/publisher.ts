import amqp from "amqplib";
import { PAYMENT_QUEUES } from "../config/eventContracts";

const CONFIRM_TIMEOUT_MS = 5000;

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;
type AmqpConfirmChannel = Awaited<ReturnType<AmqpConnection["createConfirmChannel"]>>;

let connection: AmqpConnection | null = null;
let channel: AmqpConfirmChannel | null = null;
let connectingPromise: Promise<void> | null = null;

async function assertQueueWithDlq(ch: AmqpConfirmChannel, queueName: string, dlqName: string) {
    await ch.assertQueue(dlqName, { durable: true });
    await ch.bindQueue(dlqName, PAYMENT_QUEUES.DLX, dlqName);
    await ch.assertQueue(queueName, {
        durable: true,
        deadLetterExchange: PAYMENT_QUEUES.DLX,
        deadLetterRoutingKey: dlqName,
    });
}

export async function connectRabbitMQ(): Promise<void> {
    if (channel) return;
    if (connectingPromise) return connectingPromise;

    connectingPromise = (async () => {
        const rabbitmqUrl = process.env.RABBITMQ_URL;
        if (!rabbitmqUrl) {
            throw new Error("RABBITMQ_URL is not defined");
        }

        const conn = await amqp.connect(rabbitmqUrl);
        conn.on("error", (err) => {
            console.error("RabbitMQ connection error:", err);
        });
        conn.on("close", () => {
            connection = null;
            channel = null;
        });

        const ch = await conn.createConfirmChannel();
        ch.on("error", (err) => {
            console.error("RabbitMQ channel error:", err);
        });
        ch.on("close", () => {
            channel = null;
        });

        await ch.assertExchange(PAYMENT_QUEUES.DLX, "direct", { durable: true });
        await assertQueueWithDlq(ch, PAYMENT_QUEUES.PAYMENT_SUCCESSFUL, PAYMENT_QUEUES.PAYMENT_SUCCESSFUL_DLQ);
        await assertQueueWithDlq(ch, PAYMENT_QUEUES.PAYMENT_FAILED, PAYMENT_QUEUES.PAYMENT_FAILED_DLQ);
        await assertQueueWithDlq(ch, PAYMENT_QUEUES.PAYMENT_REFUNDED, PAYMENT_QUEUES.PAYMENT_REFUNDED_DLQ);

        connection = conn;
        channel = ch;
        console.log("PaymentService connected to RabbitMQ");
    })();

    try {
        await connectingPromise;
    } finally {
        connectingPromise = null;
    }
}

export async function publishPaymentEvent(queueName: string, data: unknown): Promise<void> {
    if (!channel) {
        await connectRabbitMQ();
    }

    const ch = channel;
    if (!ch) {
        throw new Error("RabbitMQ confirm channel is not initialized");
    }

    await new Promise<void>((resolve, reject) => {
        let settled = false;

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error(`RabbitMQ publish confirmation timed out for ${queueName}`));
        }, CONFIRM_TIMEOUT_MS);

        ch.sendToQueue(
            queueName,
            Buffer.from(JSON.stringify(data)),
            {
                persistent: true,
                contentType: "application/json",
            },
            (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (err) return reject(err);
                resolve();
            }
        );
    });
}

export async function closeRabbitMQ(): Promise<void> {
    try {
        if (channel) {
            await channel.close();
            channel = null;
        }
    } finally {
        if (connection) {
            await connection.close();
            connection = null;
        }
    }
}
