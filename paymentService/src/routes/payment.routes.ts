import { Router } from "express";
import { createOrder } from "../controllers/payment.controllers";

export const paymentRouter = Router();

paymentRouter.post('/orders', createOrder);