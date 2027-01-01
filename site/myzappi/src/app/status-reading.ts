import { catchError, defer, map, merge, NEVER, Observable, of, repeat, scan, startWith, switchMap, take, timer } from 'rxjs';

export interface StatusReading<T> {
  readonly state: 'loading' | 'fresh' | 'stale' | 'unavailable' | 'paused';
  readonly value: T | null;
  readonly readAt: Date | null;
}

export const LOADING_READING: StatusReading<never> = { state: 'loading', value: null, readAt: null };

export function observeReading<T>(
  read: () => Observable<T>, retry: Observable<unknown>, interval?: number, paused$: Observable<boolean> = of(false)
): Observable<StatusReading<T>> {
  // Wait from completion so a slow response can't introduce overlapping status requests.
  const readings = defer(read).pipe(
    map(value => ({ state: 'fresh' as const, value, readAt: new Date() })),
    catchError(() => of(null)),
    repeat({ delay: () => merge(retry, interval === undefined ? NEVER : timer(interval)).pipe(take(1)) })
  );

  return paused$.pipe(
    switchMap(paused => paused ? of('paused' as const) : readings),
    scan((previous: StatusReading<T>, result): StatusReading<T> => {
      if (result === 'paused') {
        return { ...previous, state: 'paused' };
      }
      return result ?? { ...previous, state: previous.value === null ? 'unavailable' : 'stale' };
    }, LOADING_READING),
    startWith(LOADING_READING)
  );
}
