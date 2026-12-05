import { NextFunction, Request, Response } from "express";
import { db } from "../prisma/db";
import { hash, verify } from "@node-rs/argon2";
import {
    AuthTokenPayload,
    createAccessToken,
    createDbBackendToken,
    createSessionToken,
    hashToken,
    TokenType,
    verifyJwtToken,
} from "../utils/tokens";
import { sendPasswordResetEmail, sendVerificationEmail } from "../utils/mailservice";
import crypto from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from "jose";


export async function signup(req:Request, res: Response) {
    try {
        const {email, password, username} = req.body ?? {};

        if(typeof email !== 'string' || !email.trim()){
            return res.status(400).json({
                error: "Email is required."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (normalizedEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ error: "Invalid email address." });
        }

        if(typeof password !== 'string' || password.length < 8 || password.length > 128){
            return res.status(400).json({
                error: "Password must be between 8 and 128 characters"
            });
        }

        if (typeof username !== "string" || !username.trim()) {
            return res.status(400).json({
                error: "Username is required",
            });
        }

        if (username.trim().length > 150) {
            return res.status(400).json({
                error: "Username must be of less than 150 characters",
            });
        }

        const existingUser = await db.orm.public.User.where({email: normalizedEmail}).first();

        if(existingUser){
            return res.status(409).json({
                error: "An account with this email already exists"
            });
        }

        const passwordHash = await hash(password, {
            memoryCost: 19456,
            timeCost: 2,
            outputLen: 32,
            parallelism: 1,
        });

        const { user, tokenData, newUser } = await db.transaction(async (tx) => {
            const createdUser = await tx.orm.public.User.create({
                email: normalizedEmail,
                passwordHash,
                username: username.trim(),
            });

            const verificationToken = await createDbBackendToken(TokenType.emailVerification, {
                userId: createdUser.id,
                email: createdUser.email,
            });

            await tx.orm.public.Token.create({
                userId: createdUser.id,
                tokenHash: verificationToken.tokenHash,
                type: TokenType.emailVerification,
                expiresAt: verificationToken.expiresAt,
            });

            const safeUser = await tx.orm.public.User
                .where({ id: createdUser.id })
                .select('id', 'email', 'username', 'role', 'emailVerifiedAt', 'createdAt')
                .first();

            return { user: createdUser, tokenData: verificationToken, newUser: safeUser };
        });

        let emailSent = true;
        try {
            await sendVerificationEmail(user.email, user.username as string, tokenData.rawToken);
        } catch (mailError) {
            emailSent = false;
            console.error("Failed to send verification email during signup:", mailError);
        }

        return res.status(201).json({
            message: emailSent
                ? "Account created successfully, please verify your email"
                : "Account created, but verification email failed to send. Please use /resend-verification.",
            newUser
        });


    } catch (error) {
        console.log("Signup error: ", error);
        return res.status(500).json({
            error: "Internal server error"
        });
    }
}

export function googleAuth(req: Request, res: Response){
    const state = crypto.randomBytes(32).toString("hex");
    const codeVerifier = crypto.randomBytes(32).toString("base64url");

    const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");

    const cookieOpts = {
        httpOnly: true,
        sameSite: "lax" as const,
        secure: process.env.NODE_ENV === "production",
        maxAge: 10*60*1000,
    };

    res.cookie("oauth_state", state, cookieOpts);
    res.cookie("oauth_code_verifier", codeVerifier, cookieOpts);

    const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
        response_type: "code",
        scope: "openid email profile",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        access_type: "online",
        prompt: "select_account",
    });

    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

const GOOGLE_JWKS = createRemoteJWKSet(
    new URL("https://www.googleapis.com/oauth2/v3/certs")
);

export async function googleCallback(req: Request, res: Response) {
    try {
        const { code, state } = req.query;
        const storedState = req.cookies?.oauth_state;
        const codeVerifier = req.cookies?.oauth_code_verifier;

        const clearOAuthCookieOpts = {
            httpOnly: true,
            sameSite: "lax" as const,
            secure: process.env.NODE_ENV === "production",
        };    

        res.clearCookie("oauth_state", clearOAuthCookieOpts);
        res.clearCookie("oauth_code_verifier", clearOAuthCookieOpts);

        if (
            typeof code !== "string" ||
            typeof state !== "string" ||
            !storedState ||
            state !== storedState ||
            !codeVerifier
        ) {
            return res.status(400).json({ error: "Invalid OAuth state or code" });
        }

        // 1. Exchange authorization code for tokens
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                code,
                client_id: process.env.GOOGLE_CLIENT_ID!,
                client_secret: process.env.GOOGLE_CLIENT_SECRET!,
                redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
                grant_type: "authorization_code",
                code_verifier: codeVerifier,
            }),
        });

        if (!tokenRes.ok) {
            return res.status(401).json({ error: "Failed to exchange Google code" });
        }

        const tokenJson = (await tokenRes.json()) as { id_token?: string };
        if (!tokenJson.id_token) {
            return res.status(401).json({ error: "Missing Google ID token" });
        }

        // 2. Verify Google's ID token
        const { payload } = await jwtVerify(tokenJson.id_token, GOOGLE_JWKS, {
            issuer: ["https://accounts.google.com", "accounts.google.com"],
            audience: process.env.GOOGLE_CLIENT_ID!,
        });

        const googleId = payload.sub;
        const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : null;
        const emailVerified = payload.email_verified === true;
        const name = typeof payload.name === "string" ? payload.name.slice(0, 150) : null;

        if (!googleId || !email || !emailVerified) {
            return res.status(400).json({ error: "Verified Google email is required" });
        }

        // 3. Find existing OAuthAccount or link/create User

        // ===================================================
        // let oauthAccount = await db.orm.public.OAuthAccount
        //     .where({ provider: "google", providerAccountId: googleId })
        //     .first();

        // let user = oauthAccount
        //     ? await db.orm.public.User.where({ id: oauthAccount.userId }).first()
        //     : await db.orm.public.User.where({ email }).first();

        // if (!user) {
        //     user = await db.orm.public.User.create({
        //         email,
        //         username: name,
        //         emailVerifiedAt: new Date(),
        //     });

        //     await publishUserCreated({
        //         userId: user.id,
        //         email: user.email,
        //         createdAt: new Date().toISOString()
        //     });
        // } else if (!user.emailVerifiedAt) {
        //     // Google verified this email, so mark it verified
        //     user = await db.orm.public.User
        //         .where({ id: user.id })
        //         .update({ emailVerifiedAt: new Date() });
        // }

        // if(!user){
        //     return res.status(500).json({
        //         error: "Failed to create user"
        //     })
        // }

        // if (!oauthAccount) {
        //     await db.orm.public.OAuthAccount.create({
        //         userId: user?.id,
        //         provider: "google",
        //         providerAccountId: googleId,
        //     });
        // }
        //  =================================================

        const user = await db.transaction(async (tx) => {
            const oauthAccount = await tx.orm.public.OAuthAccount
                                                    .where({provider: "google", providerAccountId: googleId})
                                                    .first();
            let foundUser = oauthAccount ? await tx.orm.public.User.where({id: oauthAccount.userId}).first() :
                                           await tx.orm.public.User.where({email}).first();

            const shouldPublishUserCreated = !foundUser || !foundUser.emailVerifiedAt;

            if(!foundUser){
                foundUser = await tx.orm.public.User.create({
                    email,
                    username: name,
                    emailVerifiedAt: new Date(),
                });
            }else if(!foundUser.emailVerifiedAt){
                foundUser = await tx.orm.public.User
                    .where({ id: foundUser.id })
                    .update({ emailVerifiedAt: new Date(), passwordHash: null });
                if(!foundUser){
                    throw new Error("Failed to update user");
                }
                await tx.orm.public.Token.where({ userId: foundUser.id }).delete();
                await tx.orm.public.Session.where({ userId: foundUser.id }).delete();
            }

            if (!foundUser) {
                throw new Error("Failed to create user");
            }

            if (!oauthAccount) {
                await tx.orm.public.OAuthAccount.create({
                    userId: foundUser.id,
                    provider: "google",
                    providerAccountId: googleId,
                });
            }

            if (shouldPublishUserCreated) {
                await tx.orm.public.OutboxEvent.create({
                    eventType: "user.created",
                    payload: {
                        userId: foundUser.id,
                        email: foundUser.email,
                        createdAt: new Date().toISOString(),
                    },
                });
            }

            return foundUser;
        })

        // 4. Create Session + Access Token
        const sessionToken = await createSessionToken();
        await db.orm.public.Session.create({
            userId: user?.id,
            tokenHash: sessionToken.tokenHash,
            userAgent: req.get("user-agent") ?? null,
            ipAddress: req.ip?.slice(0, 45) ?? null,
            expiresAt: sessionToken.expiresAt,
        });

        const accessToken = await createAccessToken({
            userId: user.id,
            email: user.email,
            role: user.role,
        });

        // 5. Store session token in httpOnly cookie & redirect to frontend
        res.cookie("refresh_token", sessionToken.rawToken, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            expires: sessionToken.expiresAt,
        });

        // return res.redirect(
        //     `${process.env.FRONTEND_URL}/auth/callback#accessToken=${encodeURIComponent(accessToken)}`
        // );
        // temporarily replaced until frontend is developed

        return res.status(200).json({
    message: "Google OAuth successful",
    accessToken,
    user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
    },
});
    } catch (error) {
        console.error("Google OAuth error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function refreshToken(req: Request, res: Response){
    try {
        if(!req.session || !req.authUser){
            return res.status(401).json({error: "Unauthorized"});
        }

        const newSession = await createSessionToken();

        const rotated = await db.orm.public.Session
            .where({
                id: req.session.id,
                tokenHash: req.session.tokenHash,
                revokedAt: null,
            })
            .update({
                tokenHash: newSession.tokenHash,
                previousTokenHash: req.session.tokenHash,
                expiresAt: newSession.expiresAt,
                userAgent: req.get("user-agent") ?? null,
                ipAddress: req.ip?.slice(0, 45) ?? null,
            });

        if (!rotated) {
            await db.orm.public.Session
                .where({ familyId: req.session.familyId })
                .update({ revokedAt: new Date() });
            return res.status(401).json({ error: "Refresh token reuse detected" });
        }

        const accessToken = await createAccessToken({
            userId: req.authUser.id,
            email: req.authUser.email,
            role: req.authUser.role,
        });

        res.cookie("refresh_token", newSession.rawToken, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            expires: newSession.expiresAt,
        });

        return res.status(200).json({ accessToken });
    } catch (error) {
        console.error("Refresh token error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function login(req: Request, res: Response) {
    try {
        const { email, password } = req.body ?? {};

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({ error: "Email is required." });
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (normalizedEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ error: "Invalid email address." });
        }

        if (typeof password !== "string" || !password) {
            return res.status(400).json({ error: "Password is required." });
        }

        if (password.length > 128) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        const user = await db.orm.public.User.where({ email: normalizedEmail }).first();

        if (!user) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        if (!user.passwordHash) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        const isValidPassword = await verify(user.passwordHash, password);
        if (!isValidPassword) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        if (!user.emailVerifiedAt) {
            return res.status(403).json({
                error: "Please verify your email before logging in",
            });
        }

        const sessionToken = await createSessionToken();
        await db.orm.public.Session.create({
            userId: user.id,
            tokenHash: sessionToken.tokenHash,
            userAgent: req.get("user-agent") ?? null,
            ipAddress: req.ip?.slice(0, 45) ?? null,
            expiresAt: sessionToken.expiresAt,
        });

        const accessToken = await createAccessToken({
            userId: user.id,
            email: user.email,
            role: user.role,
        });

        res.cookie("refresh_token", sessionToken.rawToken, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            expires: sessionToken.expiresAt,
        });

        return res.status(200).json({
            accessToken,
            user: {
                id: user.id,
                email: user.email,
                username: user.username,
                role: user.role,
            },
        });
    } catch (error) {
        console.error("Login error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function forgotPassword(req: Request, res: Response) {
    try {
        const { email } = req.body ?? {};

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({ error: "Email is required." });
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (normalizedEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ error: "Invalid email address." });
        }

        const user = await db.orm.public.User.where({ email: normalizedEmail }).first();

        if (!user || !user.passwordHash) {
            return res.status(400).json({
                message: "If an account exists, a password reset link has been sent.",
            });
        }

        await db.orm.public.Token
            .where({ userId: user.id, type: TokenType.passwordReset })
            .delete();

        const tokenData = await createDbBackendToken(TokenType.passwordReset, {
            userId: user.id,
            email: user.email,
        });

        await db.orm.public.Token.create({
            userId: user.id,
            tokenHash: tokenData.tokenHash,
            type: TokenType.passwordReset,
            expiresAt: tokenData.expiresAt,
        });

        await sendPasswordResetEmail(
            user.email,
            user.username ?? "there",
            tokenData.rawToken
        );

        return res.status(200).json({
            message: "Password reset link sent to your email",
        });
    } catch (error) {
        console.error("Forgot password error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function resetPassword(req: Request, res: Response) {
    try {
        const { token } = req.query;
        const { password } = req.body ?? {};

        if (typeof token !== "string" || !token.trim()) {
            return res.status(400).json({ error: "Reset token is required." });
        }

        if (typeof password !== "string" || password.length < 8 || password.length > 128) {
            return res.status(400).json({
                error: "Password must be between 8 and 128 characters",
            });
        }

        let payload: AuthTokenPayload;
        try {
            payload = await verifyJwtToken<AuthTokenPayload>(token);
        } catch {
            return res.status(400).json({ error: "Invalid or expired reset token" });
        }

        if (payload.type !== TokenType.passwordReset) {
            return res.status(400).json({ error: "Invalid or expired reset token" });
        }

        const tokenHash = hashToken(token);
        const tokenRecord = await db.orm.public.Token
            .where({ tokenHash, type: TokenType.passwordReset })
            .first();

        if (!tokenRecord) {
            return res.status(400).json({ error: "Invalid or expired reset token" });
        }

        if (tokenRecord.expiresAt <= new Date()) {
            await db.orm.public.Token.where({ id: tokenRecord.id }).delete();
            return res.status(400).json({ error: "Reset token has expired" });
        }

        const passwordHash = await hash(password, {
            memoryCost: 19456,
            timeCost: 2,
            outputLen: 32,
            parallelism: 1,
        });

        await db.transaction(async (tx) => {
            await tx.orm.public.User
                .where({ id: tokenRecord.userId })
                .update({ passwordHash });

            await tx.orm.public.Token
                .where({ id: tokenRecord.id })
                .delete();

            await tx.orm.public.Session
                .where({ userId: tokenRecord.userId })
                .delete();
        });

        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
        });

        return res.status(200).json({
            message: "Password has been reset successfully",
        });
    } catch (error) {
        console.error("Reset password error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function verifyEmail(req: Request, res: Response) {
    try {
        const { token } = req.query;

        if (typeof token !== "string" || !token.trim()) {
            return res.status(400).json({ error: "Verification token is required." });
        }

        let payload: AuthTokenPayload;
        try {
            payload = await verifyJwtToken<AuthTokenPayload>(token);
        } catch {
            return res.status(400).json({ error: "Invalid or expired verification token" });
        }

        if (payload.type !== TokenType.emailVerification) {
            return res.status(400).json({ error: "Invalid or expired verification token" });
        }

        const tokenHash = hashToken(token);
        const result = await db.transaction(async (tx) => {
            const tokenRecord = await tx.orm.public.Token
                .where({ tokenHash, type: TokenType.emailVerification })
                .first();

            if (!tokenRecord) {
                return { status: 400 as const, error: "Invalid or expired verification token" };
            }

            if (tokenRecord.expiresAt <= new Date()) {
                await tx.orm.public.Token.where({ id: tokenRecord.id }).delete();
                return { status: 400 as const, error: "Verification token has expired" };
            }

            const verifiedUser = await tx.orm.public.User
                .where({ id: tokenRecord.userId, emailVerifiedAt: null })
                .update({ emailVerifiedAt: new Date() });

            await tx.orm.public.Token
                .where({ id: tokenRecord.id })
                .delete();

            if (verifiedUser) {
                await tx.orm.public.OutboxEvent.create({
                    eventType: "user.created",
                    payload: {
                        userId: verifiedUser.id,
                        email: verifiedUser.email,
                        createdAt: new Date().toISOString(),
                    },
                });
            }

            return { status: 200 as const, message: "Email verified successfully" };
        });

        if ("error" in result) {
            return res.status(result.status).json({ error: result.error });
        }

        return res.status(result.status).json({ message: result.message });
    } catch (error) {
        console.error("Verify email error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function resendVerification(req: Request, res: Response) {
    try {
        const { email } = req.body ?? {};

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({ error: "Email is required." });
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (normalizedEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ error: "Invalid email address." });
        }

        const user = await db.orm.public.User.where({ email: normalizedEmail }).first();

        if (!user || user.emailVerifiedAt) {
            return res.status(200).json({ message: "If an unverified account exists, a verification email has been sent.", });
        }

        await db.orm.public.Token
            .where({ userId: user.id, type: TokenType.emailVerification })
            .delete();

        const tokenData = await createDbBackendToken(TokenType.emailVerification, {
            userId: user.id,
            email: user.email,
        });

        await db.orm.public.Token.create({
            userId: user.id,
            tokenHash: tokenData.tokenHash,
            type: TokenType.emailVerification,
            expiresAt: tokenData.expiresAt,
        });

        await sendVerificationEmail(
            user.email,
            user.username ?? "there",
            tokenData.rawToken
        );

        return res.status(200).json({ message: "Verification email sent" });
    } catch (error) {
        console.error("Resend verification error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function logout(req: Request, res: Response) {
    try {
        if (!req.session) {
            return res.status(401).json({ error: "Unauthorized" });
        }

        await db.orm.public.Session.where({ id: req.session.id }).delete();

        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
        });

        return res.status(200).json({ message: "Logged out successfully" });
    } catch (error) {
        console.error("Logout error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function logoutAll(req: Request, res: Response) {
    try {
        if (!req.authUser) {
            return res.status(401).json({ error: "Unauthorized" });
        }

        await db.orm.public.Session.where({ userId: req.authUser.id }).delete();

        res.clearCookie("refresh_token", {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
        });

        return res.status(200).json({ message: "Logged out from all devices successfully" });
    } catch (error) {
        console.error("Logout all error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

