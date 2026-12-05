import dotenv from "dotenv";
dotenv.config();

import app from "./app";
import { closeRedis, connectRedis } from "./middleware/rateLimiter";

const PORT = Number(process.env.PORT) || 8080;

async function startGateway() {
    await connectRedis();

    const server = app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });

    const shutdown = async () => {
        await closeRedis();
        server.close(() => process.exit(0));
    };

    process.on("SIGINT", () => void shutdown());
    process.on("SIGTERM", () => void shutdown());
}

startGateway().catch((err) => {
    console.error("Failed to start gateway:", err);
    process.exit(1);
});