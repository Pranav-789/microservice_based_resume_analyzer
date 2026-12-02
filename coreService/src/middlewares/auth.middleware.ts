import { NextFunction, Request, Response } from "express";

export function requireAuth(req: Request, res: Response, next: NextFunction) {
    const userId = req.headers["x-user-id"];
    if (typeof userId !== "string" || !userId.trim()) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    req.user = {
        userId,
        email: typeof req.headers["x-user-email"] === "string" ? req.headers["x-user-email"] : undefined,
        role: typeof req.headers["x-user-role"] === "string" ? req.headers["x-user-role"] : undefined,
    };

    return next();
}