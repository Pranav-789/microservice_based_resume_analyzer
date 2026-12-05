import rateLimit from "express-rate-limit";
import RedisStore from "rate-limit-redis";
import {createClient} from "redis";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const redisClient = createClient({url: redisUrl});
let connectPromise: Promise<void> | null = null;

redisClient.on("error", (err) =>{
    console.error("Redis client error: ", err);
});

export async function connectRedis(): Promise<void> {
    if(redisClient.isOpen) return;
    if (!connectPromise) {
        connectPromise = redisClient
            .connect()
            .then(() => {
                console.log("Gateway connected to Redis");
            })
            .finally(() => {
                connectPromise = null;
            });
    }
    await connectPromise;
}

export async function closeRedis(): Promise<void> {
    if(redisClient.isOpen){
        await redisClient.quit();
    }
}

function createRedisStore(prefix: string){
    return new RedisStore({
        prefix,
        sendCommand: async (...args: string[]) => {
            if(!redisClient.isOpen){
                await connectRedis();
            }
            return redisClient.sendCommand(args)
        },
    });
}

export const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 15,                // 15 requests per IP per window
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createRedisStore("rl:auth:"),
    message: { message: "Too many authentication requests, please try again later." },
});

export const upgradeRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createRedisStore("rl:upgrade:"),
    message: { message: "Too many upgrade requests, please try again later." },
});