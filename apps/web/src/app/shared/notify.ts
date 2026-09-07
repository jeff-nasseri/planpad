import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

/** Pull a human-readable message out of an API error response. */
export function extractError(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error;
    if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      return (body as { error: string }).error;
    }
    if (typeof body === 'string' && body.length) return body;
    return err.message || fallback;
  }
  return fallback;
}

@Injectable({ providedIn: 'root' })
export class Notify {
  private readonly snack = inject(MatSnackBar);

  success(message: string): void {
    this.snack.open(message, 'OK', { duration: 2500 });
  }

  error(message: string): void {
    this.snack.open(message, 'Dismiss', { duration: 5000, panelClass: 'snack-error' });
  }

  fromError(err: unknown, fallback = 'Something went wrong'): void {
    this.error(extractError(err, fallback));
  }
}
