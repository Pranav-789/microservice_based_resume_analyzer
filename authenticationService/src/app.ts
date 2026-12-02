import express, { Request, Response } from "express";
import dotenv from "dotenv";
import { connectDB } from "./config/connectDB";
import { transporter } from "./utils/mailservice";
import { authRouter } from "./routes/auth.routes";
import cookieParser from "cookie-parser";
import { connect } from "./events/publisher";
import { startOutboxWorker } from "./workers/outbox.worker";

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

        startOutboxWorker();

        await connect();
        console.log("Server is connected to messaging queue");

        app.listen(PORT, () => {
            console.log(`Server is up and running at port ${PORT}`);
        });
    } catch (error) {
        console.log('There was an error connecting to db: ', error);
        process.exit(1);
    }
}

startServer();
