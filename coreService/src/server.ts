import express, { Request, Response } from "express";
import dotenv from "dotenv";
import { connectDB } from "./config/db.config";
import { closeConsumer, startConsumer } from "./events/consumer";
import {
    startCreditRefreshWorker,
    stopCreditRefreshWorker,
} from "./workers/creditRefresh.worker";
import { subscriptionRouter } from "./routes/subscription.routes";
import { verifyInternalSecret } from "./middlewares/internalAuth.middleware";
import { db } from "./prisma/db";

dotenv.config();

const app = express();

app.use(express.json());

const PORT = process.env.PORT || 8002;

app.use("/api/subscriptions", verifyInternalSecret, subscriptionRouter);

app.get("/core-health", (_req: Request, res: Response) => {
    return res.status(200).json({
        message: "The Core Service server is healty and running",
    });
});

async function startCoreService() {
    try {
        await connectDB();
        console.log("Server is successfully connected to DB.");

        await startConsumer();
        startCreditRefreshWorker();

        const server = app.listen(PORT, () => {
            console.log("Core Service server is up and running on " + PORT);
        });

        const shutdown = async () => {
            stopCreditRefreshWorker();
            await closeConsumer().catch((err) => console.error("Error closing RabbitMQ consumer:", err));
            await db.close().catch((err) => console.error("Error closing DB:", err));
            server.close(() => process.exit(0));
        };

        process.on("SIGINT", () => void shutdown());
        process.on("SIGTERM", () => void shutdown());
    } catch (error) {
        console.log("There was an error starting the server ", error);
        process.exit(1);
    }
}

startCoreService();
