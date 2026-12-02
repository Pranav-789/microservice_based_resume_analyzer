import express, { NextFunction, Request, Response } from "express";
import handler from "./routes/handler";

const app = express();

app.use(express.raw({
    type: "*/*",
    limit: "10mb"
}));

app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    if(err.name === "TimeoutError" || err.name === "AbortError"){
        return res.status(504).json({message: "Gateway Timeout"});
    }

    return res.status(502).json({message: "Bad Gateway"});
})

app.get(
    "/health", (req: Request, res: Response) => {
        return res.status(200).json({
            status: "Ok",
            service: "Gateway Service"
        });
    }
);

app.use(handler);

export default app;