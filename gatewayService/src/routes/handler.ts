import { Request, Response } from "express";
import { findRoute } from "./routeResolver";
import { RouteConfig } from "./routes.types";
import routes from "../config/routes.json";
import { proxyRequest } from "../services/proxy";

async function handler(req: Request, res: Response){
    try {
     const route = findRoute(req.path, routes as RouteConfig[]);

    if(!route){
        return res.status(404).json({
            message: "Route not found"
        });
    }

    const response = await proxyRequest(req, route);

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
        console.error("Gateway proxy error:", error);

        return res.status(502).json({
            message: "Bad Gateway"
        });
    }
}

export default handler;