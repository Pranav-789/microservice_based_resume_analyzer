import { Request, Response } from "express";
import { db } from "../prisma/db"
import { createDefaultSubscription } from "../services/subscription.service";


export async function me(req: Request, res: Response) {
    const id = req.user?.userId;
    if(!id){
        return res.status(401).json({
            message: "Unauthorized request"
        });
    }
    try {
        let sub = await db.orm.public.Subscription.where({userId: id}).first();

        if(!sub){
            sub = await createDefaultSubscription(id);
        }

        return res.status(200).json({
           planType: sub.planType,
           currentCredits: sub.currentCredits,
           planExpiry: sub.expireAt
        });
    } catch (error) {
        console.error("Get subscription error:", error);
        return res.status(500).json({
            error: "Internal server error",
        });
    }
}

export async function updgradeToPlusRequest(req: Request, res: Response){const userId = req.user?.userId;
    if(!userId){
        return res.status(401).json({
            message: "Unauthorized request"
        });
    }

    try{
        // requirements {userId, intended Plan, }
    } catch(error){
        console.error("Upgrade error:", error);
        return res.status(500).json({
            error: "Internal server error",
        });
    }
    
}