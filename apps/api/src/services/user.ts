import type { UserProfile } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapUser } from '../db/mappers';

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  profile_picture: string | null;
  date_of_birth: string;
  totp_secret: string | null;
  totp_enabled: number;
  session_timeout_minutes: number;
  created_at: string;
}

export function getUserRow(): UserRow {
  return getDb().prepare('SELECT * FROM app_user WHERE id = 1').get() as UserRow;
}

export function getUserProfile(): UserProfile {
  return mapUser(getUserRow());
}
