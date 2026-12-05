import { NextFunction, Request, Response } from "express";
import { hashToken } from "../utils/tokens";
import { db } from "../prisma/db";

export async function validateRefreshToken(
    req: Request, res: Response, next: NextFunction
) {
    try {
        const rawToken = req.cookies?.refresh_token;

    if (typeof rawToken !== "string" || !/^[a-f0-9]{64}$/i.test(rawToken)) {
      return res.status(401).json({ error: "Refresh token is required" });
    }

    const tokenHash = hashToken(rawToken);

    const session = await db.orm.public.Session.where({tokenHash}).first();

    if (!session) {
        const reusedSession = await db.orm.public.Session
            .where({ previousTokenHash: tokenHash })
            .first();

        if (reusedSession) {
            await db.orm.public.Session
                .where({ familyId: reusedSession.familyId })
                .update({ revokedAt: new Date() });
        }

        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax" as const,
            secure: process.env.NODE_ENV === "production",
        });

        return res.status(401).json({ error: "Invalid refresh token" });
    }

    if (session.revokedAt !== null) {
        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax" as const,
            secure: process.env.NODE_ENV === "production",
        });

        return res.status(401).json({ error: "Refresh token revoked" });
    }

    if(session.expiresAt <= new Date()){
        await db.orm.public.Session.where({id: session.id}).delete();
        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax" as const,
            secure: process.env.NODE_ENV === "production",
        });
        return res.status(401).json({error: "Refresh token expired"});
    }

    const user = await db.orm.public.User.where({id: session.userId}).select("id", "email", "role").first();

    if(!user){
        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax" as const,
            secure: process.env.NODE_ENV === "production",
        });
        return res.status(401).json({error: "User not found!"});
    }

    req.session = {
        id: session.id,
        userId: session.userId,
        expiresAt: session.expiresAt,
        familyId: session.familyId,
        tokenHash: session.tokenHash
    };
    req.authUser = user;

    return next();
    } catch (error) {
        console.error("Refresh token validation error: ", error);
        return res.status(500).json({error: "Internal server error"});
    }
}