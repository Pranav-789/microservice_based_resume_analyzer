import { Request } from "express";
import { RouteConfig } from "../routes/routes.types";

export async function proxyRequest(req: Request, route: RouteConfig): Promise<Response>{
    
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

    for(const [key, value] of Object.entries(req.headers)){
        if(value && !["host", "content-length", "connection"].includes(key.toLowerCase())){
            headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        }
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