import express, { NextFunction, Request, Response } from "express";
import handler from "./routes/handler";
import helmet from "helmet";
import cors from "cors";
import { authRateLimiter, upgradeRateLimiter } from "./middleware/rateLimiter";

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({
    origin: (process.env.ALLOWED_ORIGIN ?? "").split(",").map((o)=>o.trim()).filter(Boolean),
    credentials: true,
}));

app.use(express.raw({
    type: "*/*",
    limit: "1mb"
}));

app.use("/api/auth/login", authRateLimiter);
app.use("/api/auth/signup", authRateLimiter);
app.use("/api/auth/forgot-password", authRateLimiter);
app.use("/api/auth/resend-verification", authRateLimiter);
app.use("/api/auth/reset-password", authRateLimiter);
app.use("/api/auth/google", authRateLimiter);
app.use("/api/subscriptions/upgrade-plus", upgradeRateLimiter);

app.get(
    "/health", (req: Request, res: Response) => {
        return res.status(200).json({
            status: "Ok",
            service: "Gateway Service"
        });
    }
);

app.use(handler);

app.use(
    (
        err: Error & { type?: string; status?: number },
        _req: Request,
        res: Response,
        _next: NextFunction
    ) => {
        if (err.type === "entity.too.large" || err.status === 413) {
            return res.status(413).json({ message: "Payload Too Large" });
        }
        if (err.name === "TimeoutError" || err.name === "AbortError") {
            return res.status(504).json({ message: "Gateway Timeout" });
        }

        return res.status(502).json({ message: "Bad Gateway" });
    }
);

export default app;