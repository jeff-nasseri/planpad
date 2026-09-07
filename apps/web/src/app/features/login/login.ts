import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { isTotpChallenge } from '@planpad/shared';
import { AuthService } from '../../core/auth.service';
import { Notify } from '../../shared/notify';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    FormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notify = inject(Notify);

  readonly username = signal('admin');
  readonly password = signal('');
  readonly totp = signal('');
  readonly requiresTotp = signal(false);
  readonly loading = signal(false);

  submit(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.auth
      .login({
        username: this.username(),
        password: this.password(),
        totp: this.requiresTotp() ? this.totp() : undefined,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          if (isTotpChallenge(res)) {
            this.requiresTotp.set(true);
            this.notify.success('Enter your authenticator code');
          } else {
            void this.router.navigateByUrl('/');
          }
        },
        error: (err) => {
          this.loading.set(false);
          this.notify.fromError(err, 'Login failed');
        },
      });
  }
}
