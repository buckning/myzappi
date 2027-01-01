import { fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { observeReading, StatusReading } from './status-reading';

describe('observeReading', () => {
  it('treats zero as measured, retains the last reading on failure and stops after teardown', fakeAsync(() => {
    const retry = new Subject<void>();
    const readings: StatusReading<number>[] = [];
    const read = jasmine.createSpy('read').and.returnValues(of(0), throwError(() => new Error()), of(5));
    const subscription = observeReading<number>(read, retry, 15_000).subscribe(reading => readings.push(reading));

    expect(readings[0].state).toBe('loading');
    expect(readings[1].state).toBe('fresh');
    expect(readings[1].value).toBe(0);
    tick(15_000);
    expect(readings[2].state).toBe('stale');
    expect(readings[2].value).toBe(0);
    expect(readings[2].readAt).toBe(readings[1].readAt);

    retry.next();
    expect(readings[3].state).toBe('fresh');
    expect(readings[3].value).toBe(5);
    subscription.unsubscribe();
    tick(30_000);
    expect(read).toHaveBeenCalledTimes(3);
  }));

  it('allows a manual retry after a failed one-time read', () => {
    const retry = new Subject<void>();
    const states: string[] = [];
    const read = jasmine.createSpy('read').and.returnValues(throwError(() => new Error()), of(60));
    const subscription = observeReading(read, retry).subscribe(reading => states.push(reading.state));

    expect(states).toEqual(['loading', 'unavailable']);
    retry.next();
    expect(states).toEqual(['loading', 'unavailable', 'fresh']);
    subscription.unsubscribe();
  });

  it('cancels a read on pause, retains the last value and immediately reads again on resume', fakeAsync(() => {
    const paused = new BehaviorSubject(false);
    const retry = new Subject<void>();
    const inFlight = new Subject<number>();
    const read = jasmine.createSpy('read').and.returnValues(of(0), inFlight, of(5));
    const readings: StatusReading<number>[] = [];
    const subscription = observeReading<number>(read, retry, 15_000, paused).subscribe(reading => readings.push(reading));
    const lastReading = readings.at(-1)!;

    tick(15_000);
    expect(inFlight.observed).toBeTrue();

    paused.next(true);
    expect(inFlight.observed).toBeFalse();
    expect(readings.at(-1)).toEqual({ ...lastReading, state: 'paused' });
    retry.next();
    tick(30_000);
    expect(read).toHaveBeenCalledTimes(2);

    paused.next(false);
    expect(read).toHaveBeenCalledTimes(3);
    expect(readings.at(-1)?.state).toBe('fresh');
    expect(readings.at(-1)?.value).toBe(5);
    subscription.unsubscribe();
  }));

  it('reports a paused reading without a value when sign-in is needed before the first read', () => {
    const paused = new BehaviorSubject(true);
    const read = jasmine.createSpy('read').and.returnValue(of(5));
    const readings: StatusReading<number>[] = [];
    const subscription = observeReading<number>(read, new Subject<void>(), undefined, paused)
      .subscribe(reading => readings.push(reading));

    expect(read).not.toHaveBeenCalled();
    expect(readings.at(-1)).toEqual({ state: 'paused', value: null, readAt: null });

    paused.next(false);
    expect(readings.at(-1)?.value).toBe(5);
    subscription.unsubscribe();
  });
});
