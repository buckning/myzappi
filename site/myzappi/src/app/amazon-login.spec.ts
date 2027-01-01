import { fakeAsync, tick } from '@angular/core/testing';
import { amazonClientId, completeAmazonRedirect, signInWithAmazonPopup } from './amazon-login';

type AmazonLogin = NonNullable<NonNullable<Window['amazon']>['Login']>;

describe('Amazon recovery sign-in', () => {
  const stateKey = 'myzappi-amazon-redirect-state';
  let login: jasmine.SpyObj<AmazonLogin>;
  let previousAmazon: PropertyDescriptor | undefined;
  let previousState: string | null;
  let previousUrl: string;
  let previousHistoryState: unknown;

  beforeEach(() => {
    previousAmazon = Object.getOwnPropertyDescriptor(window, 'amazon');
    previousState = sessionStorage.getItem(stateKey);
    previousUrl = window.location.href;
    previousHistoryState = history.state;
    sessionStorage.removeItem(stateKey);
    login = jasmine.createSpyObj<AmazonLogin>('Amazon Login', ['setClientId', 'authorize', 'retrieveToken']);
    setAmazonLogin(login);
  });

  afterEach(() => {
    if (previousAmazon) {
      Object.defineProperty(window, 'amazon', previousAmazon);
    } else {
      Reflect.deleteProperty(window, 'amazon');
    }
    if (previousState) {
      sessionStorage.setItem(stateKey, previousState);
    } else {
      sessionStorage.removeItem(stateKey);
    }
    history.replaceState(previousHistoryState, '', previousUrl);
  });

  it('opens a PKCE popup with a JavaScript callback and exchanges the returned code', () => {
    const receive = jasmine.createSpy('received session');
    login.retrieveToken.and.callFake((code, callback) => {
      expect(code).toBe('test-authorization-code');
      callback({ access_token: 'test-token', expires_in: 3600 });
    });

    signInWithAmazonPopup().subscribe({ next: receive, error: fail });

    const { options, callback } = popupAuthorization();
    expect(options).toEqual(jasmine.objectContaining({ scope: 'profile', popup: true, pkce: true, interactive: 'always' }));
    expect(options.state).toBeTruthy();
    expect(sessionStorage.getItem(stateKey)).toBeNull();
    expect(login.setClientId).toHaveBeenCalledOnceWith(amazonClientId);

    callback({ code: 'test-authorization-code', state: options.state });

    expect(receive).toHaveBeenCalledOnceWith(jasmine.objectContaining({ authorization: 'Bearer test-token' }));
  });

  it('does not exchange a popup code if the state does not match', () => {
    const rejected = jasmine.createSpy('popup rejected');
    signInWithAmazonPopup().subscribe({ error: rejected });
    const { options, callback } = popupAuthorization();

    callback({ code: 'test-authorization-code', state: `${options.state}-wrong` });

    expect(rejected).toHaveBeenCalledTimes(1);
    expect(login.retrieveToken).not.toHaveBeenCalled();
  });

  it('ignores an authorization callback after the popup attempt is cancelled', () => {
    const receive = jasmine.createSpy('received session');
    const subscription = signInWithAmazonPopup().subscribe({ next: receive, error: fail });
    const { options, callback } = popupAuthorization();

    subscription.unsubscribe();
    callback({ code: 'test-authorization-code', state: options.state });

    expect(login.retrieveToken).not.toHaveBeenCalled();
    expect(receive).not.toHaveBeenCalled();
  });

  it('removes OAuth parameters and consumes the state before exchanging the code', () => {
    const state = createLegacyRedirectState();
    setCallback({ code: 'test-authorization-code', state, scope: 'profile', keep: '1' });
    const savedHistory = { keep: true };
    history.replaceState(savedHistory, '', window.location.href);
    const receive = jasmine.createSpy('received session');
    const fail = jasmine.createSpy('exchange failed');

    login.retrieveToken.and.callFake((code, callback) => {
      expect(code).toBe('test-authorization-code');
      expect(window.location.search).toBe('?keep=1');
      expect(window.location.hash).toBe('#dashboard-overview');
      expect(history.state).toEqual(savedHistory);
      expect(sessionStorage.getItem(stateKey)).toBeNull();
      callback({ access_token: 'test-token', expires_in: 3600 });
    });

    const recovery = completeAmazonRedirect()!;
    recovery.subscribe({ next: receive });
    expect(receive).toHaveBeenCalledOnceWith(jasmine.objectContaining({ authorization: 'Bearer test-token' }));
    expect(completeAmazonRedirect()).toBeUndefined();
    recovery.subscribe({ error: fail });
    expect(login.retrieveToken).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledTimes(1);
  });

  it('rejects a callback with a mismatched or missing tab state', () => {
    const state = createLegacyRedirectState();
    const fail = jasmine.createSpy('invalid state');
    setCallback({ code: 'test-authorization-code', state: `${state}-wrong` });
    completeAmazonRedirect()!.subscribe({ error: fail });
    expect(sessionStorage.getItem(stateKey)).toBeNull();
    expect(window.location.search).toBe('');

    setCallback({ code: 'test-authorization-code', state });
    completeAmazonRedirect()!.subscribe({ error: fail });
    expect(window.location.search).toBe('');
    expect(fail).toHaveBeenCalledTimes(2);
    expect(login.retrieveToken).not.toHaveBeenCalled();
  });

  it('handles an authorization denial without exchanging the code', () => {
    const state = createLegacyRedirectState();
    setCallback({ state, error: 'access_denied', error_description: 'Test denial' });
    const fail = jasmine.createSpy('authorization denied');
    completeAmazonRedirect()!.subscribe({ error: fail });

    expect(fail).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(stateKey)).toBeNull();
    expect(login.retrieveToken).not.toHaveBeenCalled();
  });

  it('leaves the existing welcome sign-in callback alone', () => {
    setCallback({ code: 'test-welcome-code', state: 'welcome-sign-in' });

    expect(completeAmazonRedirect()).toBeUndefined();
    expect(window.location.search).toContain('test-welcome-code');
    expect(login.retrieveToken).not.toHaveBeenCalled();
  });

  it('exchanges a callback after the SDK arrives', fakeAsync(() => {
    const state = createLegacyRedirectState();
    setCallback({ code: 'test-authorization-code', state });
    setAmazonLogin(undefined);
    const receive = jasmine.createSpy('received session');
    completeAmazonRedirect()!.subscribe({ next: receive });
    expect(login.retrieveToken).not.toHaveBeenCalled();

    setAmazonLogin(login);
    login.retrieveToken.and.callFake((_, callback) => callback({ access_token: 'test-token', expires_in: '3600' }));
    window.dispatchEvent(new Event('myzappi:amazon-ready'));

    expect(receive).toHaveBeenCalledOnceWith(jasmine.objectContaining({ authorization: 'Bearer test-token' }));
  }));

  it('reports an error if the SDK never loads', fakeAsync(() => {
    const state = createLegacyRedirectState();
    setCallback({ code: 'test-authorization-code', state });
    setAmazonLogin(undefined);
    const fail = jasmine.createSpy('SDK unavailable');
    completeAmazonRedirect()!.subscribe({ error: fail });

    expect(fail).not.toHaveBeenCalled();
    tick(15_000);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(login.retrieveToken).not.toHaveBeenCalled();
  }));

  function popupAuthorization() {
    const [options, callback] = login.authorize.calls.mostRecent().args;
    if (typeof callback !== 'function') {
      throw new Error('Expected Amazon authorization to use a popup callback.');
    }
    return { options, callback };
  }

  function createLegacyRedirectState(): string {
    const state = 'myzappi-recovery.legacy-test-state';
    sessionStorage.setItem(stateKey, state);
    return state;
  }

  function setAmazonLogin(value: AmazonLogin | undefined): void {
    Object.defineProperty(window, 'amazon', { configurable: true, value: value ? { Login: value } : undefined });
  }

  function setCallback(parameters: Record<string, string>): void {
    const url = new URL(window.location.href);
    url.search = new URLSearchParams(parameters).toString();
    url.hash = 'dashboard-overview';
    history.replaceState(history.state, '', url);
  }
});
