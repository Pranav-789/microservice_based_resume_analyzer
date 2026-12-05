import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";

export function verifyInternalSecret(req: Request, res: Response, next: NextFunction) {
    const provided = req.header("x-internal-secret");
    const expected = process.env.INTERNAL_API_SECRET;

    if (!expected || !provided) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    const a = Buffer.from(provided);
    const b = Buffer.from(expected);

    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    return next();
}
