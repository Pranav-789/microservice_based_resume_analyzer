import { Request } from "express";
import { RouteConfig } from "../routes/routes.types";
import { AccessTokenPayload } from "../utils/jwt";

export async function proxyRequest(req: Request, route: RouteConfig, user?: AccessTokenPayload): Promise<Response>{
    
    const servicePath = Object.entries(route.pathRewrite).reduce(
        (path, [pattern, replacement]) =>
            path.replace(new RegExp(pattern), replacement),
        req.path
    );

    const normalizedServicePath = servicePath.startsWith("/")
    ? servicePath
    : `/${servicePath}`;
    
    const targetUrl = new URL(route.target);
    targetUrl.pathname = targetUrl.pathname.replace(/\/$/, "") + normalizedServicePath;
    targetUrl.search = new URL(
        req.originalUrl,
        "http://localhost"
    ).search;

    const headers = new Headers();

    const HOP_OR_TRUSTED_HEADERS = [
        "host",
        "content-length",
        "connection",
        "x-user-id",
        "x-user-email",
        "x-user-role",
        "x-internal-secret"
    ];

    for (const [key, value] of Object.entries(req.headers)) {
        if (value && !HOP_OR_TRUSTED_HEADERS.includes(key.toLowerCase())) {
            headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        }
    }

    if (user) {
        headers.set("x-user-id", user.userId);
        headers.set("x-user-email", user.email);
        headers.set("x-user-role", user.role);
    }

    if (route.name === "coreService") {
        const internalSecret = process.env.INTERNAL_API_SECRET;
        if (!internalSecret) {
            throw new Error("INTERNAL_API_SECRET is not defined");
        }
        headers.set("x-internal-secret", internalSecret);
    }

    const body = ["GET", "HEAD"].includes(req.method) || !Buffer.isBuffer(req.body) ? undefined: new Uint8Array(req.body);

    return fetch(targetUrl, {
        method: req.method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000)
    });
}