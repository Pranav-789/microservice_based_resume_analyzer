import { RouteConfig } from "./routes.types";

export function findRoute(
    path: string,
    routes: RouteConfig[]
): RouteConfig | undefined {
    return routes.find(route =>
        route.context.some(context =>
            path === context || path.startsWith(context + "/")
        )
    );
}