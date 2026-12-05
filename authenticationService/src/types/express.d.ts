import "express";

declare global {
  namespace Express {
    interface Request {
      session?: {
        id: string;
        userId: string;
        expiresAt: Date;
        familyId: string;
        tokenHash: string;
      };
      authUser?: {
        id: string;
        email: string;
        role: string;
      };
    }
  }
}