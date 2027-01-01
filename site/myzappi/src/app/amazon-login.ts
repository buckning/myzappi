import { defer, filter, fromEvent, map, Observable, of, switchMap, take, throwError, timeout } from 'rxjs';

export const amazonLoginCookie = 'amazon_Login_state_cache';
export const amazonClientId = 'amzn1.application-oa2-client.d5625b3b0b334a388b07e0f70895ab84';
const redirectStateKey = 'myzappi-amazon-redirect-state';
const redirectStatePrefix = 'myzappi-recovery.';
const sdkReadyEvent = 'myzappi:amazon-ready';
const redirectTimeoutMs = 15_000;
const callbackParameters = ['code', 'state', 'scope', 'error', 'error_description', 'error_uri'];

interface AmazonLoginOptions {
  scope: string;
  scope_data?: { profile: { essential: boolean } };
  interactive?: 'always';
  popup?: boolean;
  pkce?: boolean;
  state?: string;
}

interface AmazonAuthorizationResponse {
  code?: string;
  error?: string;
  state?: string;
}

interface AmazonTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}

interface AmazonLogin {
  setClientId(clientId: string): void;
  authorize(options: AmazonLoginOptions, next: string | ((response: AmazonAuthorizationResponse) => void)): void;
  retrieveToken(code: string, callback: (response: AmazonTokenResponse) => void): void;
  logout?(): void;
}

declare global {
  interface Window {
    amazon?: { Login?: AmazonLogin };
  }
}

export interface AmazonSession {
  authorization: string;
  expiresAt: number;
}

export function parseAmazonSession(cache: string): AmazonSession | undefined {
  const session: { access_token?: unknown; expiration_date?: unknown } | null = JSON.parse(decodeURIComponent(cache));
  const expiration = session?.expiration_date;
  const expiresAt = typeof expiration === 'string' && expiration.trim() ? Number(expiration) : expiration;
  if (typeof session?.access_token === 'string' && session.access_token &&
      typeof expiresAt === 'number' && Number.isFinite(expiresAt)) {
    return { authorization: `Bearer ${session.access_token}`, expiresAt };
  }
  return undefined;
}

export function signInWithAmazonPopup(): Observable<AmazonSession> {
  return defer(() => {
    const login = getAmazonLogin();
    if (!login) {
      return throwError(signInError);
    }

    login.setClientId(amazonClientId);
    const state = window.crypto.randomUUID();
    return new Observable<string>(subscriber => {
      login.authorize({ scope: 'profile', popup: true, interactive: 'always', pkce: true, state }, authorization => {
        if (subscriber.closed) {
          return;
        }
        if (authorization?.error || !authorization?.code || authorization.state !== state) {
          subscriber.error(signInError());
          return;
        }

        subscriber.next(authorization.code);
        subscriber.complete();
      });
    }).pipe(switchMap(code => retrieveSession(login, code)));
  });
}

export function completeAmazonRedirect(): Observable<AmazonSession> | undefined {
  const url = new URL(window.location.href);
  const params = url.searchParams;
  if (!params.has('code') && !params.has('error')) {
    return undefined;
  }

  const returnedStates = params.getAll('state');
  const codes = params.getAll('code');
  const rejected = params.has('error');
  const hasRecoveryState = returnedStates.some(state => state.startsWith(redirectStatePrefix));
  let expectedState: string | null = null;
  try {
    expectedState = window.sessionStorage.getItem(redirectStateKey);
    // Finish recovery redirects already started by older builds and leave the welcome callback to the SDK.
    if (!expectedState && !hasRecoveryState) {
      return undefined;
    }
    window.sessionStorage.removeItem(redirectStateKey);
  } catch {
    if (!expectedState && !hasRecoveryState) {
      return undefined;
    }
    expectedState = null;
  }

  try {
    callbackParameters.forEach(parameter => params.delete(parameter));
    window.history.replaceState(window.history.state, '', url);
  } catch {
    return throwError(signInError);
  }

  if (rejected || !expectedState || returnedStates.length !== 1 || returnedStates[0] !== expectedState
      || codes.length !== 1 || !codes[0]) {
    return throwError(signInError);
  }

  let exchangeStarted = false;
  return defer(() => {
    if (exchangeStarted) {
      return throwError(signInError);
    }
    exchangeStarted = true;
    return waitForAmazonLogin().pipe(
      switchMap(login => {
        login.setClientId(amazonClientId);
        return retrieveSession(login, codes[0]);
      }),
      timeout({ first: redirectTimeoutMs })
    );
  });
}

function getAmazonLogin(): AmazonLogin | undefined {
  const login = window.amazon?.Login;
  return typeof login?.retrieveToken === 'function' ? login : undefined;
}

function waitForAmazonLogin(): Observable<AmazonLogin> {
  const login = getAmazonLogin();
  return login ? of(login) : fromEvent(window, sdkReadyEvent).pipe(
    map(() => getAmazonLogin()),
    filter(login => login !== undefined),
    take(1)
  );
}

function retrieveSession(login: AmazonLogin, code: string): Observable<AmazonSession> {
  return new Observable(subscriber => {
    login.retrieveToken(code, token => {
      if (subscriber.closed) {
        return;
      }
      const expiresAt = Date.now() + Number(token?.expires_in) * 1000;
      if (token?.error || typeof token?.access_token !== 'string' || !token.access_token ||
          !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        subscriber.error(signInError());
        return;
      }

      subscriber.next({ authorization: `Bearer ${token.access_token}`, expiresAt });
      subscriber.complete();
    });
  });
}

function signInError(): Error {
  return new Error('Amazon sign-in did not complete.');
}
