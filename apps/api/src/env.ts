import 'dotenv/config';
import path from 'node:path';

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export const env = {
  port: parseInt(str('PORT', '3000'), 10),
  nodeEnv: str('NODE_ENV', 'development'),
  databasePath: path.resolve(process.cwd(), str('DATABASE_PATH', './data/planpad.sqlite')),
  jwtSecret: str('JWT_SECRET', 'planpad-dev-secret-change-me'),
  jwtExpiresIn: str('JWT_EXPIRES_IN', '7d'),
  defaultUsername: str('DEFAULT_USERNAME', 'admin'),
  defaultPassword: str('DEFAULT_PASSWORD', 'admin'),
  totpIssuer: str('TOTP_ISSUER', 'PlanPad'),
  dateOfBirth: str('DATE_OF_BIRTH', '1990-01-01'),
  /** directory holding the built Angular app (production static serving). */
  webDir: str('WEB_DIR', path.resolve(process.cwd(), 'public')),
};
