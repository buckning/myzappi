import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, inject, Injector, NgZone, OnInit, ViewChild } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { CookieService } from 'ngx-cookie-service';
import { catchError, defer, EMPTY, finalize, Observable, of, Subscription, switchMap, take, tap, throwError, timeout } from 'rxjs';
import { AmazonSession, amazonLoginCookie, completeAmazonRedirect, parseAmazonSession, signInWithAmazonPopup } from './amazon-login';
import { LoggedInContentComponent } from './logged-in-content/logged-in-content.component';
import { LOGOUT_URL, myzappiOptions, SESSION_RENEWAL_URL, SESSION_URL } from './myzappi-api';
import { MyZappiSession } from './session-expiry.interceptor';
import { SessionReauthDialogComponent, SessionReauthDialogData } from './session-reauth-dialog.component';

const maxTimeout = 2_147_483_647;

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    '(window:focus)': 'checkSessionExpiry()',
    '(document:visibilitychange)': 'checkSessionExpiry()'
  },
  standalone: false
})
export class AppComponent implements OnInit {
  title = 'My Zappi';
  loggedIn = false;
  bearerToken = '';
  sessionExpired = false;
  preparingSignIn = false;
  loadingWorkspace = false;
  workspaceLoadError = false;
  signingIn = false;
  reopening = false;
  signInError = '';
  recoveryError = '';
  readonly logoUrl = 'assets/images/myzappi-icon-floating-bar.png';

  @ViewChild(LoggedInContentComponent) private workspace?: LoggedInContentComponent;

  private readonly http = inject(HttpClient);
  private readonly cookieService = inject(CookieService);
  private readonly dialogs = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly zone = inject(NgZone);
  private readonly session = inject(MyZappiSession);
  private renewalDialog?: MatDialogRef<SessionReauthDialogComponent, 'review-draft'>;
  private signInAttempt?: Subscription;
  private renewalUnavailable = false;
  private accountId?: string;
  private cachedSession = '';
  private expiresAt?: number;
  private expiryTimer?: number;

  constructor() {
    this.destroyRef.onDestroy(() => window.clearTimeout(this.expiryTimer));
  }

  ngOnInit(): void {
    this.session.unauthorized$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.expireSession('api');
    });

    const redirect = completeAmazonRedirect();
    if (redirect) {
      this.loadingWorkspace = true;
      redirect.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: session => {
          this.loadingWorkspace = false;
          this.startWorkspace(session, this.getCookie(amazonLoginCookie));
        },
        error: () => {
          this.loadingWorkspace = false;
          this.recoveryError = 'Amazon sign-in did not finish. Sign in again to open MyZappi.';
        }
      });
      return;
    }

    const cachedSession = this.getCookie(amazonLoginCookie);
    if (!cachedSession) {
      return;
    }

    let session: AmazonSession | undefined;
    try {
      session = parseAmazonSession(cachedSession);
    } catch {
      this.cookieService.delete(amazonLoginCookie, '/');
      return;
    }
    if (!session) {
      return;
    }

    this.startWorkspace(session, cachedSession);
  }

  private startWorkspace(session: AmazonSession, cachedSession: string): void {
    this.cachedSession = cachedSession;
    this.bearerToken = session.authorization;
    this.expiresAt = session.expiresAt;
    this.session.activate(session.authorization);
    this.loadWorkspace();
  }

  loadWorkspace(): void {
    this.checkSessionExpiry();
    if (this.expiresAt === undefined || this.loadingWorkspace) {
      return;
    }

    this.loadingWorkspace = true;
    this.workspaceLoadError = false;
    this.http.get<{ accountId: string }>(SESSION_URL, { ...myzappiOptions(this.bearerToken), timeout: 15_000 }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.loadingWorkspace = false; })
    ).subscribe({
      next: response => {
        if (this.expiresAt !== undefined && response?.accountId) {
          this.accountId = response.accountId;
          this.loggedIn = true;
        } else if (!this.sessionExpired) {
          this.workspaceLoadError = true;
        }
      },
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 404) {
          // Older APIs authenticate requests without exposing the workspace owner.
          this.checkSessionExpiry();
          this.loggedIn = this.expiresAt !== undefined;
          return;
        }
        this.workspaceLoadError = !this.sessionExpired;
      }
    });
  }

  checkSessionExpiry(): void {
    if (this.expiresAt === undefined) {
      return;
    }

    const remaining = this.expiresAt - Date.now();
    if (remaining <= 0) {
      this.expireSession('clock');
      return;
    }

    window.clearTimeout(this.expiryTimer);
    this.zone.runOutsideAngular(() => {
      this.expiryTimer = window.setTimeout(() => this.zone.run(() => this.checkSessionExpiry()),
        Math.min(remaining, maxTimeout));
    });
  }

  logOut(): void {
    const options = myzappiOptions(this.session.currentAuthorization);
    this.signInAttempt?.unsubscribe();
    this.clearLocalSession();
    this.sessionExpired = false;
    this.clearAmazonLogin();

    const reload = () => window.location.reload();
    this.http.get(LOGOUT_URL, options).subscribe({ next: reload, error: reload });
  }

  openReauthDialog(): void {
    const accountId = this.renewalAvailable ? this.accountId : undefined;
    if (!this.loggedIn || !this.sessionExpired || this.renewalDialog) {
      return;
    }
    this.renewalDialog = this.dialogs.open<SessionReauthDialogComponent, SessionReauthDialogData, 'review-draft'>(SessionReauthDialogComponent, {
      ariaModal: true,
      ariaLabelledBy: 'session-reauth-title',
      ariaDescribedBy: 'session-reauth-description',
      autoFocus: 'first-heading',
      disableClose: true,
      closeOnNavigation: false,
      width: '28rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: {
        renew: accountId ? session => this.renewWorkspace(accountId, session) : undefined,
        reopen: () => this.reopenWorkspace(true)
      }
    });
    this.renewalDialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(result => {
      this.renewalDialog = undefined;
      if (result !== 'review-draft' && this.loggedIn && this.sessionExpired && this.draftRecovery) {
        this.openReauthDialog();
      }
    });
  }

  get reauthDialogOpen(): boolean {
    return !!this.renewalDialog;
  }

  get renewalAvailable(): boolean {
    return !!this.accountId && !this.renewalUnavailable;
  }

  get draftRecovery(): boolean {
    return this.workspace?.hasOpenDraft === true || this.dialogs.openDialogs.some(dialog => dialog !== this.renewalDialog);
  }

  signIn(): void {
    const accountId = this.accountId;
    if (!this.sessionExpired || !accountId || !this.renewalAvailable || this.signingIn || this.reopening) {
      return;
    }
    this.signInError = '';
    this.signingIn = true;
    this.signInAttempt = signInWithAmazonPopup().pipe(
      timeout({ first: 120_000 }),
      switchMap(session => this.renewWorkspace(accountId, session)),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.zone.run(() => { this.signingIn = false; }))
    ).subscribe({
      error: (error: unknown) => this.zone.run(() => {
        if (error instanceof HttpErrorResponse) {
          if (error.status !== 404) {
            this.signInError = error.status === 409
              ? 'Use the same Amazon account to reconnect this tab.'
              : 'MyZappi couldn’t reconnect. Try signing in again or reopen the dashboard.';
          }
        } else {
          this.signInError = 'Amazon sign-in did not finish. Try again or reopen the dashboard.';
        }
      })
    });
  }

  cancelSignIn(): void {
    this.signInAttempt?.unsubscribe();
    this.signInError = 'Sign-in was cancelled. Live updates are still paused.';
  }

  signInAndReopen(): void {
    if (this.reopening || this.signingIn || !this.canReopenWorkspace(false)) {
      return;
    }

    this.reopening = true;
    this.signInError = '';
    this.signInAttempt = this.reopenWorkspace(false).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.zone.run(() => { this.reopening = false; }))
    ).subscribe({
      error: (error: unknown) => this.zone.run(() => {
        this.signInError = error instanceof HttpErrorResponse
          ? 'Couldn’t reopen MyZappi. Try again in a moment.'
          : 'Amazon sign-in did not finish. Allow pop-ups for MyZappi and try again.';
      })
    });
  }

  private reopenWorkspace(draftLossConfirmed: boolean): Observable<void> {
    // Open the popup from the click. Browsers can block it after an asynchronous request.
    return signInWithAmazonPopup().pipe(
      timeout({ first: 120_000 }),
      switchMap(session => {
        let replacingWorkspace = false;
        return defer(() => this.zone.run(() => {
          if (!this.canReopenWorkspace(draftLossConfirmed)) {
            return EMPTY;
          }
          // The old MyZappi cookie takes precedence over the new bearer until it is cleared.
          return this.http.get<void>(LOGOUT_URL, { withCredentials: true, timeout: 5_000 });
        })).pipe(
          catchError((error: unknown) => error instanceof HttpErrorResponse && error.status === 401
            ? of(undefined) : throwError(() => error)),
          tap(() => this.zone.run(() => {
            if (this.canReopenWorkspace(draftLossConfirmed)) {
              if (session.expiresAt <= Date.now()) {
                throw new Error('The new Amazon token expired before the workspace could reopen.');
              }
              replacingWorkspace = true;
              this.replaceWorkspace(session);
            }
          })),
          finalize(() => {
            if (!replacingWorkspace) {
              this.clearRejectedAmazonLogin(session.authorization);
            }
          })
        );
      })
    );
  }

  private canReopenWorkspace(draftLossConfirmed: boolean): boolean {
    return this.loggedIn && this.sessionExpired && (draftLossConfirmed || !this.protectOpenDraft());
  }

  private replaceWorkspace(session: AmazonSession): void {
    this.clearLocalSession();
    this.sessionExpired = false;
    this.loadingWorkspace = true;
    this.dialogs.closeAll();

    // Dispose the old view and editors before a fresh sign-in can activate a different account.
    afterNextRender({ write: () => {
      this.dialogs.afterAllClosed.pipe(take(1), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.zone.run(() => {
        this.loadingWorkspace = false;
        this.startWorkspace(session, this.getCookie(amazonLoginCookie));
      }));
    } }, { injector: this.injector });
  }

  private renewWorkspace(accountId: string, session: AmazonSession): Observable<void> {
    return this.http.post<void>(SESSION_RENEWAL_URL, { accountId }, {
      ...myzappiOptions(session.authorization), timeout: 15_000
    }).pipe(tap({
      next: () => this.zone.run(() => {
        if (session.expiresAt <= Date.now()) {
          throw new Error('The renewed Amazon token expired before sign-in completed.');
        }
        this.expiresAt = session.expiresAt;
        this.sessionExpired = false;
        this.session.activate(session.authorization);
        this.checkSessionExpiry();
      }),
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 404) {
          this.zone.run(() => { this.renewalUnavailable = true; });
        }
        if (error instanceof HttpErrorResponse && (error.status === 404 || error.status === 409)) {
          this.clearRejectedAmazonLogin(session.authorization);
        }
      }
    }));
  }

  private expireSession(source: 'clock' | 'api'): void {
    if (this.sessionExpired) {
      return;
    }
    this.sessionExpired = true;
    this.signInError = '';
    this.workspaceLoadError = false;
    this.clearExpiryTimer();

    if (this.loggedIn) {
      this.session.pause();
      this.protectOpenDraft();
      return;
    }

    const currentCache = this.getCookie(amazonLoginCookie);
    const cacheWasReplaced = !!currentCache && currentCache !== this.cachedSession;
    this.clearLocalSession();

    if (cacheWasReplaced) {
      return;
    }
    this.clearAmazonLogin();

    if (source === 'clock') {
      // MyZappi's cookie can outlive Amazon's token. Send only the cookie so cleanup cannot create a new session.
      this.preparingSignIn = true;
      this.http.get(LOGOUT_URL, { withCredentials: true, timeout: 5_000 }).pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { this.preparingSignIn = false; })
      ).subscribe({ error: () => undefined });
    }
  }

  private protectOpenDraft(): boolean {
    if (!this.draftRecovery) {
      return false;
    }
    this.openReauthDialog();
    return true;
  }

  private clearLocalSession(): void {
    this.clearExpiryTimer();
    this.session.end();
    this.accountId = undefined;
    this.renewalUnavailable = false;
    this.cachedSession = '';
    this.loggedIn = false;
    this.bearerToken = '';
  }

  private clearExpiryTimer(): void {
    window.clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
    this.expiresAt = undefined;
  }

  private clearRejectedAmazonLogin(authorization: string): void {
    const cache = this.getCookie(amazonLoginCookie);
    try {
      if (cache && parseAmazonSession(cache)?.authorization === authorization) {
        this.clearAmazonLogin();
      }
    } catch {
      // A partial SDK cache does not identify the rejected account.
    }
  }

  private clearAmazonLogin(): void {
    this.cookieService.delete(amazonLoginCookie, '/');
    window.amazon?.Login?.logout?.();
  }

  getCookie(name: string): string {
    const prefix = `${name}=`;
    return document.cookie.split(';').map(cookie => cookie.trimStart())
      .find(cookie => cookie.startsWith(prefix))?.slice(prefix.length) ?? '';
  }
}
