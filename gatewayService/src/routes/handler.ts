import { Request, Response, NextFunction } from "express";
import { findRoute } from "./routeResolver";
import { RouteConfig } from "./routes.types";
import routes from "../config/routes.json";
import { proxyRequest } from "../services/proxy";
import { AccessTokenPayload, verifyAccessToken } from "../utils/jwt";
import path from "node:path";

async function handler(req: Request, res: Response, next: NextFunction){
    try {
    if (req.path.includes("..") || req.originalUrl.includes("..")) {
        return res.status(400).json({ message: "Invalid request path" });
    }

    const normalizedPath = path.posix.normalize(req.path);
    const route = findRoute(normalizedPath, routes as RouteConfig[]);

    if(!route){
        return res.status(404).json({
            message: "Route not found"
        });
    }

    let user: AccessTokenPayload | undefined;

    if (route.requiresAuth) {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ')) {
            return res.status(401).json({ message: 'Missing or invalid Authorization header' });
        }

        try {
            user = await verifyAccessToken(authHeader.slice(7).trim());
        } catch {
            return res.status(401).json({ message: 'Invalid or expired token' });
        }
    }

    const response = await proxyRequest(req, route, user);

    res.status(response.status);

    response.headers.forEach((value, key) => {
        if (![
                "content-encoding",
                "content-length",
                "transfer-encoding",
                "connection",
                "set-cookie",
            ].includes(key.toLowerCase())) {
                res.setHeader(key, value);
            }
    });

    const setCookies = response.headers.getSetCookie();
    if(setCookies.length > 0){
        res.setHeader("set-cookie", setCookies);
    }

    const data = Buffer.from(await response.arrayBuffer());
    res.send(data);
    } catch (error) {
        if (
            error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError")
        ) {
            return next(error);
        }
        console.error("Gateway proxy error:", error);
        return res.status(502).json({ message: "Bad Gateway" });
    }
}

export default handler;