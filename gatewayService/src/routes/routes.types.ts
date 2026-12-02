export interface RouteConfig{
    name: string;
    context: string[];
    target: string;
    pathRewrite: Record<string, string>;
    requiresAuth?:boolean
}

