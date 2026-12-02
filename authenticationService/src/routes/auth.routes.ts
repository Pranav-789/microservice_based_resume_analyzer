import {Router} from 'express'
import {
    forgotPassword,
    googleAuth,
    googleCallback,
    login,
    logout,
    logoutAll,
    refreshToken,
    resendVerification,
    resetPassword,
    signup,
    verifyEmail,
} from '../controllers/auth.controller';
import { validateRefreshToken } from '../middleware/validateRefreshToken';

export const authRouter = Router();

authRouter.post('/signup', signup);
authRouter.post('/login', login);
authRouter.get('/verify-email', verifyEmail);
authRouter.post('/resend-verification', resendVerification);
authRouter.post('/forgot-password', forgotPassword);
authRouter.post('/reset-password', resetPassword);
authRouter.get("/google", googleAuth);
authRouter.get("/google/callback", googleCallback);
authRouter.post("/refresh", validateRefreshToken, refreshToken);
authRouter.post("/logout", validateRefreshToken, logout);
authRouter.post("/logout-all", validateRefreshToken, logoutAll);