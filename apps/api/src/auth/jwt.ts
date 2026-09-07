import jwt from 'jsonwebtoken';
import { env } from '../env';

export interface TokenPayload {
  sub: number;
}

export function signToken(userId: number, expiresInMinutes?: number): string {
  const expiresIn =
    expiresInMinutes && expiresInMinutes > 0 ? `${expiresInMinutes}m` : env.jwtExpiresIn;
  return jwt.sign({ sub: userId }, env.jwtSecret as jwt.Secret, {
    expiresIn,
  } as jwt.SignOptions);
}

export function verifyToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, env.jwtSecret as jwt.Secret);
  return decoded as unknown as TokenPayload;
}
