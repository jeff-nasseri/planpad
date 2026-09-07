import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  ABOUT,
  SESSION_TIMEOUT_MAX,
  SESSION_TIMEOUT_MIN,
  type TotpSetupResponse,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { NavConfigService } from '../../core/nav-config.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';

/** A section in the settings left sidebar. */
interface SettingsSection {
  id: string;
  label: string;
  icon: string;
}

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, MatIconModule, MatTooltipModule],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class Settings {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly navConfig = inject(NavConfigService);

  readonly about = ABOUT;

  /** Left-sidebar sections; the active one drives the content panel. */
  readonly sections: SettingsSection[] = [
    { id: 'account', label: 'Account', icon: 'lock' },
    { id: 'profile', label: 'Profile', icon: 'person' },
    { id: 'twofactor', label: 'Two-Factor', icon: 'shield' },
    { id: 'navigation', label: 'Feature Category', icon: 'category' },
    { id: 'data', label: 'Data', icon: 'database' },
    { id: 'about', label: 'About', icon: 'info' },
    { id: 'danger', label: 'Danger Zone', icon: 'warning' },
  ];
  readonly activeSection = signal('account');

  // ---- Feature Category (sidebar layout editor) ----
  readonly navCatalog = this.navConfig.catalog;
  readonly navCategories = this.navConfig.categories;
  readonly navCustomised = this.navConfig.customised;
  readonly newCategoryName = signal('');
  readonly user = this.auth.user;
  readonly totpEnabled = computed(() => this.user()?.totpEnabled ?? false);

  readonly sessionTimeoutMin = SESSION_TIMEOUT_MIN;
  readonly sessionTimeoutMax = SESSION_TIMEOUT_MAX;
  readonly sessionTimeoutOptions = [10, 15, 30, 45, 60, 90, 120] as const;

  // Password tab
  readonly currentPassword = signal('');
  readonly newPassword = signal('');
  readonly confirmPassword = signal('');

  // Profile tab
  readonly username = signal('');
  readonly dateOfBirth = signal('');
  readonly profilePicture = signal<string | null>(null);

  // 2FA tab
  readonly setup = signal<TotpSetupResponse | null>(null);
  readonly totpCode = signal('');

  // Session tab
  readonly sessionTimeout = signal(SESSION_TIMEOUT_MAX);

  readonly busy = signal(false);

  constructor() {
    this.auth.getProfile().subscribe({
      next: (u) => {
        this.username.set(u.username);
        this.dateOfBirth.set(u.dateOfBirth);
        this.profilePicture.set(u.profilePicture);
        this.sessionTimeout.set(u.sessionTimeoutMinutes ?? SESSION_TIMEOUT_MAX);
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  // ---- Feature Category ----
  createCategory(): void {
    const name = this.newCategoryName().trim();
    if (!name) {
      this.notify.error('Enter a category name');
      return;
    }
    this.navConfig.createCategory(name);
    this.newCategoryName.set('');
  }

  renameCategory(id: string, label: string): void {
    this.navConfig.renameCategory(id, label);
  }

  deleteCategory(id: string): void {
    this.navConfig.deleteCategory(id);
  }

  moveCategory(id: string, dir: -1 | 1): void {
    this.navConfig.moveCategory(id, dir);
  }

  /** Assign a sidebar item to a category (empty value = top level). */
  assignItem(link: string, categoryId: string): void {
    this.navConfig.assign(link, categoryId || null);
  }

  categoryOf(link: string): string {
    return this.navConfig.categoryOf(link);
  }

  resetNav(): void {
    this.confirm
      .open({
        title: 'Reset sidebar',
        message: 'Remove all custom categories and move every item back to the top level?',
        confirmText: 'Reset sidebar',
      })
      .subscribe((ok) => {
        if (ok) {
          this.navConfig.reset();
          this.notify.success('Sidebar reset');
        }
      });
  }

  // ---- Password ----
  changePassword(): void {
    if (this.newPassword().length < 4) {
      this.notify.error('New password must be at least 4 characters');
      return;
    }
    if (this.newPassword() !== this.confirmPassword()) {
      this.notify.error('New passwords do not match');
      return;
    }
    this.busy.set(true);
    this.auth
      .changePassword({ currentPassword: this.currentPassword(), newPassword: this.newPassword() })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.currentPassword.set('');
          this.newPassword.set('');
          this.confirmPassword.set('');
          this.notify.success('Password changed');
        },
        error: (err) => {
          this.busy.set(false);
          this.notify.fromError(err);
        },
      });
  }

  // ---- Profile ----
  onPictureSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => this.profilePicture.set(reader.result as string);
    reader.readAsDataURL(file);
  }

  clearPicture(): void {
    this.profilePicture.set(null);
  }

  saveProfile(): void {
    this.busy.set(true);
    this.auth
      .updateProfile({
        username: this.username(),
        dateOfBirth: this.dateOfBirth(),
        profilePicture: this.profilePicture(),
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.notify.success('Profile updated');
        },
        error: (err) => {
          this.busy.set(false);
          this.notify.fromError(err);
        },
      });
  }

  // ---- Session timeout ----
  setSessionTimeout(v: string): void {
    this.sessionTimeout.set(Number(v));
  }

  sessionTimeoutLabel(minutes: number): string {
    if (minutes < 60) return `${minutes} minutes`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const hourLabel = `${hours} hour${hours === 1 ? '' : 's'}`;
    return rest === 0 ? hourLabel : `${hourLabel} ${rest} minutes`;
  }

  saveSessionTimeout(): void {
    this.busy.set(true);
    this.auth.updateProfile({ sessionTimeoutMinutes: this.sessionTimeout() }).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify.success('Session timeout updated');
      },
      error: (err) => {
        this.busy.set(false);
        this.notify.fromError(err);
      },
    });
  }

  // ---- Two-factor (Google Authenticator) ----
  beginSetup(): void {
    this.busy.set(true);
    this.auth.setup2fa().subscribe({
      next: (s) => {
        this.busy.set(false);
        this.setup.set(s);
        this.totpCode.set('');
      },
      error: (err) => {
        this.busy.set(false);
        this.notify.fromError(err);
      },
    });
  }

  confirmEnable(): void {
    this.busy.set(true);
    this.auth.enable2fa(this.totpCode().trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.setup.set(null);
        this.totpCode.set('');
        this.notify.success('Two-factor authentication enabled');
      },
      error: (err) => {
        this.busy.set(false);
        this.notify.fromError(err);
      },
    });
  }

  disable2fa(): void {
    this.busy.set(true);
    this.auth.disable2fa(this.totpCode().trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.totpCode.set('');
        this.notify.success('Two-factor authentication disabled');
      },
      error: (err) => {
        this.busy.set(false);
        this.notify.fromError(err);
      },
    });
  }

  cancelSetup(): void {
    this.setup.set(null);
    this.totpCode.set('');
  }

  // ---- Data: export / import ----
  exportData(): void {
    this.api.exportData().subscribe({
      next: (data) => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'planpad-export.json';
        a.click();
        URL.revokeObjectURL(url);
        this.notify.success('Database exported');
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  onImportSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      input.value = '';
      let parsed: unknown;
      try {
        parsed = JSON.parse(reader.result as string);
      } catch {
        this.notify.error('That file is not valid JSON');
        return;
      }
      this.confirm
        .open({
          title: 'Import database',
          message:
            'This will OVERWRITE all existing planning data (routines, weeks, backlog, ideas, notes and pages) with the contents of this file. This cannot be undone.',
          danger: true,
          confirmText: 'Overwrite everything',
        })
        .subscribe((ok) => {
          if (!ok) return;
          this.api.importData(parsed as never).subscribe({
            next: (res) => {
              const total = Object.values(res.imported).reduce((a, b) => a + b, 0);
              this.notify.success(`Imported ${total} records. Refresh to see them.`);
            },
            error: (err) => this.notify.fromError(err),
          });
        });
    };
    reader.readAsText(file);
  }

  // ---- Danger zone ----
  purge(): void {
    this.confirm
      .open({
        title: 'Purge all data',
        message:
          'This permanently deletes ALL planning data: routines, weeks, backlog cards, ideas, notes and pages. Your account is kept. This cannot be undone.',
        danger: true,
        confirmText: 'Purge everything',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.purge().subscribe({
          next: () => this.notify.success('All data purged'),
          error: (err) => this.notify.fromError(err),
        });
      });
  }
}
