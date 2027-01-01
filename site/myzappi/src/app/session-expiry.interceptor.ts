import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, catchError, distinctUntilChanged, filter, map, of, Subject, switchMap, take, throwError } from 'rxjs';
import { LOGOUT_URL, MYZAPPI_API, SESSION_RENEWAL_URL } from './myzappi-api';

@Injectable({ providedIn: 'root' })
export class MyZappiSession {
  // A null authorization pauses reads during reauthentication. An empty string ends the session.
  private readonly authorization = new BehaviorSubject<string | null>('');
  private readonly rejectedToken = new Subject<void>();

  readonly ready$ = this.authorization.pipe(filter(authorization => authorization !== null), take(1));
  readonly paused$ = this.authorization.pipe(map(authorization => authorization === null), distinctUntilChanged());
  readonly unauthorized$ = this.rejectedToken.asObservable();

  get currentAuthorization(): string | null {
    return this.authorization.value;
  }

  get paused(): boolean {
    return this.authorization.value === null;
  }

  activate(authorization: string): void {
    this.authorization.next(authorization);
  }

  pause(): void {
    this.authorization.next(null);
  }

  end(): void {
    this.authorization.next('');
  }

  reportUnauthorized(authorization: string): void {
    if (this.currentAuthorization === authorization) {
      this.rejectedToken.next();
    }
  }
}

export const sessionExpiryInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.headers.get('Authorization')?.startsWith('Bearer ') ||
      !request.url.startsWith(`${MYZAPPI_API}/`) ||
      request.url === SESSION_RENEWAL_URL || request.url === LOGOUT_URL) {
    return next(request);
  }

  const session = inject(MyZappiSession);
  const read = request.method === 'GET' || request.method === 'HEAD';

  const send = (authorization: string | null, retryRead: boolean): ReturnType<typeof next> => {
    if (!authorization) {
      return throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Sign in required', url: request.url }));
    }

    return next(request.clone({ setHeaders: { Authorization: authorization } })).pipe(catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        session.reportUnauthorized(authorization);
        if (retryRead && session.currentAuthorization !== authorization) {
          return session.ready$.pipe(switchMap(current => send(current, false)));
        }
      }
      return throwError(() => error);
    }));
  };

  // Editors and pollers can capture their opening token. Resolve it here so they can stay mounted.
  const authorization$ = read ? session.ready$ : of(session.currentAuthorization);
  return authorization$.pipe(switchMap(authorization => send(authorization, read)));
};
