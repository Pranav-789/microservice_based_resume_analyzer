import express, { Request, Response } from "express";
import dotenv from "dotenv";
import { connectDB } from "./config/connectDB";
import { transporter } from "./utils/mailservice";
import { authRouter } from "./routes/auth.routes";
import cookieParser from "cookie-parser";
import { closeRabbitMQ, connect } from "./events/publisher";
import { startOutboxWorker, stopOutboxWorker } from "./workers/outbox.worker";
import { db } from "./prisma/db";

dotenv.config();

const PORT = Number(process.env.PORT) || 8001;

const app = express();

app.use(express.json());
app.use(cookieParser());

app.use('/api/auth', authRouter);

app.get("/auth-health", (req: Request, res: Response) => {
    return res.status(200).json({
        message: "The authentication service is up and running"
    });
})

async function startServer() {
    try {
        await connectDB();
        console.log(`Server is connected to database`);

        await transporter.verify();
        console.log("Server is ready to take our messages");

        await connect().catch((err) => {
            console.error("Initial RabbitMQ connection failed (worker will retry):", err);
        });

        startOutboxWorker();

        const server = app.listen(PORT, () => {
            console.log(`Server is up and running at port ${PORT}`);
        });

        const shutdown = async () => {
            stopOutboxWorker();
            await closeRabbitMQ().catch((err) => console.error("Error closing RabbitMQ:", err));
            await db.close().catch((err) => console.error("Error closing DB:", err));
            server.close(() => process.exit(0));
        };

        process.on("SIGINT", () => void shutdown());
        process.on("SIGTERM", () => void shutdown());
    } catch (error) {
        console.log('There was an error connecting to db: ', error);
        process.exit(1);
    }
}

startServer();
