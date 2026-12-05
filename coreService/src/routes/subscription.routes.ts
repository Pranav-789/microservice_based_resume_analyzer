import { Router } from "express";
import { me, upgradeToPlus } from "../controllers/subscription.controller";
import { requireAuth } from "../middlewares/auth.middleware";

export const subscriptionRouter = Router();

subscriptionRouter.get("/me", requireAuth, me);
subscriptionRouter.post("/upgrade-plus", requireAuth, upgradeToPlus);
