import 'dotenv/config';
import crypto from 'node:crypto';
import { JWTPayload, jwtVerify } from 'jose';

const rawPublicKey = process.env.RS_PUBLIC_KEY?.replace(/\\n/g, '\n');
if (!rawPublicKey) {
    throw new Error('RS_PUBLIC_KEY must be set');
}

const publicKey = crypto.createPublicKey(rawPublicKey);

export interface AccessTokenPayload extends JWTPayload {
    userId: string;
    email: string;
    role: string;
    type: 'access';
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const { payload } = await jwtVerify<AccessTokenPayload>(token, publicKey, {
        algorithms: ['RS256'],
        issuer: "auth-service",
        audience: "project2-api"
    });

    if (payload.type !== 'access' || !payload.userId) {
        throw new Error('Invalid token type');
    }

    return payload;
}