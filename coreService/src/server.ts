import express, { Request, Response } from "express";
import dotenv from "dotenv";
import { connectDB } from "./config/db.config";
import { startConsumer } from "./events/consumer";
import { startCreditRefreshWorker } from "./workers/creditRefresh.worker";

dotenv.config();

const app = express();

app.use(express.json());

const PORT = process.env.PORT || 8002

app.get('/core-health', (req: Request, res: Response) =>{
    return res.status(200).json({
        message: "The Core Service server is healty and running"
    });
});

async function startCoreService() {
    try {
        await connectDB();
        console.log("Server is successfully connected to DB.");

        await startConsumer();
        startCreditRefreshWorker();

        app.listen(PORT, ()=>{
            console.log('Core Service server is up and runnin on ' + PORT);
        });
    } catch (error) {
        console.log('There was an starting the server ', error);
        process.exit(1);
    }
}

startCoreService();