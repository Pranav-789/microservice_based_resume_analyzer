import express from "express";
import dotenv from "dotenv";
import { db } from "./prisma/db";
import { paymentRouter } from "./routes/payment.routes";
import { handlePaymentWebhook } from "./controllers/webhook.controller";
import { closeRabbitMQ, connectRabbitMQ } from "./events/publisher";
import { startOutboxWorker, stopOutboxWorker } from "./workers/outbox.worker";
import { verifyInternalSecret } from "./middlewares/internalAuth.middleware";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8003;

// Raw body required before express.json() for Razorpay webhook signature verification
app.post(
    "/api/payments/webhook",
    express.raw({ type: "application/json" }),
    handlePaymentWebhook
);

app.use(express.json());

app.get("/payment-health", (_req, res) => {
    return res.status(200).json({
        message: "payment is service is healthy and running.",
    });
});

app.use("/internal/payments", verifyInternalSecret, paymentRouter);

async function startPaymentService() {
    try {
        await db.connect();
        console.log("PaymentService connected to DB.");

        await connectRabbitMQ().catch((err) => {
            console.error("Initial RabbitMQ connection failed (will retry in worker):", err);
        });

        startOutboxWorker();

        const server = app.listen(PORT, () => {
            console.log(`PaymentService is up and running at PORT ${PORT}`);
        });

        const shutdown = async () => {
            await stopOutboxWorker();
            await closeRabbitMQ().catch((err) => console.error("Error closing RabbitMQ:", err));
            await db.close().catch((err) => console.error("Error closing DB:", err));
            server.close(() => process.exit(0));
        };

        process.on("SIGINT", () => void shutdown());
        process.on("SIGTERM", () => void shutdown());
    } catch (error) {
        console.error("Failed to start PaymentService:", error);
        process.exit(1);
    }
}

startPaymentService();
