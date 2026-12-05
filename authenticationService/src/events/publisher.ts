import amqp from "amqplib";
import { UserCreatedEvent } from "../config/eventContracts";

const QUEUE_NAME = "user.created";
const DLX_NAME = "user.events.dlx";
const DLQ_NAME = "user.created.dlq";

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;
type AmqpChannel = Awaited<ReturnType<AmqpConnection["createConfirmChannel"]>>;

let connection: AmqpConnection | null = null;
let channel: AmqpChannel | null = null;
let connectingPromise: Promise<void> | null = null;


export async function connect(): Promise<void> {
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

        await ch.assertQueue(QUEUE_NAME, { 
            durable: true,
            deadLetterExchange: DLX_NAME,
            deadLetterRoutingKey: DLQ_NAME,
        });

        connection = conn;
        channel = ch;
        console.log("Connected to RabbitMQ");
    })();

    try {
        await connectingPromise;
    } finally {
        connectingPromise = null;
    }
}

const CONFIRM_TIMEOUT_MS = 5000;

export async function publishUserCreated(data: UserCreatedEvent): Promise<void> {
    if (!channel) await connect();

    const ch = channel;
    if (!ch) {
        throw new Error("RabbitMQ channel is not initialized");
    }

    await new Promise<void>((resolve, reject) => {
        let settled = false;

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error("RabbitMQ publish confirmation timed out"));
        }, CONFIRM_TIMEOUT_MS);

        ch.sendToQueue(
            QUEUE_NAME,
            Buffer.from(JSON.stringify(data)),
            {
                persistent: true,
                contentType: "application/json",
            },
            (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (err) {
                    reject(err);
                    return;
                }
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