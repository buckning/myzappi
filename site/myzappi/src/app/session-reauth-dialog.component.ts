import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, NgZone } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { finalize, Observable, Subscription, switchMap, timeout } from 'rxjs';
import { AmazonSession, signInWithAmazonPopup } from './amazon-login';

export interface SessionReauthDialogData {
  renew?(session: AmazonSession): Observable<void>;
  reopen(): Observable<void>;
}

@Component({
  selector: 'app-session-reauth-dialog',
  imports: [MatDialogModule],
  templateUrl: './session-reauth-dialog.component.html',
  styleUrl: './session-reauth-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class SessionReauthDialogComponent {
  private readonly dialog = inject(MatDialogRef<SessionReauthDialogComponent>);
  private readonly data: SessionReauthDialogData = inject(MAT_DIALOG_DATA);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private attempt?: Subscription;
  private renewRouteMissing = false;

  signingIn = false;
  confirmingReopen = false;
  reopening = false;
  error = '';

  get renewalAvailable(): boolean {
    return !!this.data.renew && !this.renewRouteMissing;
  }

  signIn(): void {
    const renew = this.data.renew;
    if (!renew || this.signingIn || this.renewRouteMissing || this.confirmingReopen) {
      return;
    }
    this.error = '';
    this.signingIn = true;

    this.attempt = signInWithAmazonPopup().pipe(
      timeout({ first: 120_000 }),
      switchMap(renew),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.zone.run(() => { this.signingIn = false; }))
    ).subscribe({
      next: () => this.zone.run(() => this.dialog.close()),
      error: (error: unknown) => this.zone.run(() => {
        if (error instanceof HttpErrorResponse) {
          if (error.status === 404) {
            this.renewRouteMissing = true;
          } else {
            this.error = error.status === 409
              ? 'Use the same Amazon account to continue with this draft.'
              : 'MyZappi couldn’t confirm your sign-in. Try again.';
          }
        } else {
          this.error = 'Amazon sign-in could not be completed. Allow pop-ups for MyZappi and try again.';
        }
      })
    });
  }

  cancelSignIn(): void {
    this.attempt?.unsubscribe();
  }

  requestReopen(): void {
    if (this.signingIn || this.reopening) {
      return;
    }
    this.error = '';
    this.confirmingReopen = true;
  }

  confirmReopen(): void {
    if (!this.confirmingReopen || this.reopening) {
      return;
    }

    this.error = '';
    this.reopening = true;
    this.attempt = this.data.reopen().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.zone.run(() => { this.reopening = false; }))
    ).subscribe({
      error: (error: unknown) => this.zone.run(() => {
        this.error = error instanceof HttpErrorResponse
          ? 'Couldn’t reopen MyZappi. Your draft is still here. Try again.'
          : 'Amazon sign-in did not finish. Allow pop-ups for MyZappi and try again.';
      })
    });
  }
}
