import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { env } from '../env';

export function generateSecret(): string {
  return authenticator.generateSecret();
}

export function otpauthUrl(username: string, secret: string): string {
  return authenticator.keyuri(username, env.totpIssuer, secret);
}

export function qrDataUrl(otpauth: string): Promise<string> {
  return QRCode.toDataURL(otpauth);
}

export function verifyTotp(token: string, secret: string): boolean {
  try {
    return authenticator.verify({ token: token.replace(/\s+/g, ''), secret });
  } catch {
    return false;
  }
}
