import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import {
  isTotpChallenge,
  type ChangePasswordRequest,
  type LoginRequest,
  type LoginResponse,
  type TotpSetupResponse,
  type UpdateProfileRequest,
  type UserProfile,
} from '@planpad/shared';

const TOKEN_KEY = 'planpad_token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly token = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  readonly user = signal<UserProfile | null>(null);
  readonly isAuthenticated = computed(() => this.token() !== null);

  login(req: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>('/api/auth/login', req).pipe(
      tap((res) => {
        if (!isTotpChallenge(res)) this.setSession(res.token, res.user);
      }),
    );
  }

  logout(): Observable<unknown> {
    return this.http.post('/api/auth/logout', {});
  }

  loadMe(): Observable<UserProfile> {
    return this.http.get<UserProfile>('/api/auth/me').pipe(tap((u) => this.user.set(u)));
  }

  changePassword(req: ChangePasswordRequest): Observable<unknown> {
    return this.http.post('/api/auth/change-password', req);
  }

  getProfile(): Observable<UserProfile> {
    return this.http.get<UserProfile>('/api/profile').pipe(tap((u) => this.user.set(u)));
  }

  updateProfile(input: UpdateProfileRequest): Observable<UserProfile> {
    return this.http.put<UserProfile>('/api/profile', input).pipe(tap((u) => this.user.set(u)));
  }

  setup2fa(): Observable<TotpSetupResponse> {
    return this.http.post<TotpSetupResponse>('/api/auth/2fa/setup', {});
  }

  enable2fa(token: string): Observable<unknown> {
    return this.http
      .post('/api/auth/2fa/enable', { token })
      .pipe(tap(() => this.user.update((u) => (u ? { ...u, totpEnabled: true } : u))));
  }

  disable2fa(token: string): Observable<unknown> {
    return this.http
      .post('/api/auth/2fa/disable', { token })
      .pipe(tap(() => this.user.update((u) => (u ? { ...u, totpEnabled: false } : u))));
  }

  setSession(token: string, user: UserProfile): void {
    localStorage.setItem(TOKEN_KEY, token);
    this.token.set(token);
    this.user.set(user);
  }

  clearSession(): void {
    localStorage.removeItem(TOKEN_KEY);
    this.token.set(null);
    this.user.set(null);
  }
}
