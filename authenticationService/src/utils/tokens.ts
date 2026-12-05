import 'dotenv/config';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify, JWTPayload } from 'jose';


export const TokenType = {
    refresh: 'refresh',
    emailVerification: 'email_verification',
    passwordReset: 'password_reset',
} as const;

export type TokenType = (typeof TokenType)[keyof typeof TokenType];

const rawPrivateKey = process.env.RS_PRIVATE_KEY?.replace(/\\n/g, '\n');
const rawPublicKey = process.env.RS_PUBLIC_KEY?.replace(/\\n/g, '\n');

if (!rawPrivateKey || !rawPublicKey) {
    throw new Error('RS_PRIVATE_KEY and RS_PUBLIC_KEY must be set');
}

const privateKey = crypto.createPrivateKey(rawPrivateKey);
const publicKey = crypto.createPublicKey(rawPublicKey);

const TTL_SECONDS: Record<TokenType, number> = {
    refresh: 7*24*60*60,
    email_verification: 24*60*60,
    password_reset: 15*60
}

export interface AuthTokenPayload extends JWTPayload {
    userId: string;
    type: TokenType;
    email?: string;
}

export function hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createDbBackendToken(
    type: TokenType,
    payload: {userId: string; email?: string}
){
    const ttl = TTL_SECONDS[type];
    const expiresAt = new Date(Date.now() + ttl*1000);

    const rawToken = await new SignJWT({
        userId: payload.userId,
        type,
        ...(payload.email && {email: payload.email}),
    }).setProtectedHeader({alg:'RS256'})
      .setIssuer("auth-service")
      .setAudience("project2-api")
      .setSubject(payload.userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .sign(privateKey);

    const tokenHash = hashToken(rawToken);

    return {rawToken, tokenHash, expiresAt};
}

export async function createAccessToken(
    payload: {userId: string; email: string, role: string;}
){
    return await new SignJWT({
        userId: payload.userId,
        email: payload.email,
        role: payload.role,
        type: 'access',
    }).setProtectedHeader({alg: "RS256"})
      .setIssuer("auth-service")
      .setAudience("project2-api")
      .setSubject(payload.userId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey);
}

export async function createSessionToken(){
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    return { rawToken, tokenHash, expiresAt };
}

export async function verifyJwtToken<T extends JWTPayload>(
    token: string
): Promise<T>{
    const {payload} = await jwtVerify(token, publicKey, {
        algorithms: ['RS256'],
        issuer: "auth-service",
        audience: "project2-api",
    });
    return payload as T;
}