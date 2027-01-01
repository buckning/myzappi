import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { CookieService } from 'ngx-cookie-service';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';
import { AppComponent } from './app.component';
import { AutomationDialogComponent, AutomationDialogData } from './automation-dialog/automation-dialog.component';
import { FloatingHeaderComponent } from './floating-header/floating-header.component';
import { LoggedInContentComponent } from './logged-in-content/logged-in-content.component';
import { LoggedOutContentComponent } from './logged-out-content/logged-out-content.component';
import { MYZAPPI_API, myzappiOptions } from './myzappi-api';
import { sessionExpiryInterceptor } from './session-expiry.interceptor';
import { TariffPanelComponent } from './tariff-panel/tariff-panel.component';

type TestAmazonAuthorizationCallback = (result: { code: string; state: string }) => void;

interface TestAmazonLogin {
  authorize(options: { popup?: boolean; pkce?: boolean; state: string },
    next: string | TestAmazonAuthorizationCallback): void;
  retrieveToken(code: string, callback: (result: { access_token: string; expires_in: number }) => void): void;
  logout(): void;
  setClientId(clientId: string): void;
}

describe('AppComponent', () => {
  const hubUrl = `${MYZAPPI_API}/v2/hub`;
  const logoutUrl = `${MYZAPPI_API}/logout`;
  const sessionUrl = `${MYZAPPI_API}/session`;
  const renewUrl = `${sessionUrl}/renew`;
  const tariffUrl = `${MYZAPPI_API}/tariff`;
  const bearerToken = 'Bearer test-access-token';
  const renewedToken = 'renewed-test-access-token';
  const accountId = 'test-owner';
  const tariffNameSelector = 'app-tariff-panel form input[type="text"]';
  const device = { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' };

  let httpTestingController: HttpTestingController;
  let deleteCookie: jasmine.Spy;
  let login: jasmine.SpyObj<TestAmazonLogin>;
  let previousAmazon: PropertyDescriptor | undefined;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [AppComponent, AutomationDialogComponent, FloatingHeaderComponent, LoggedInContentComponent,
        LoggedOutContentComponent, TariffPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS,
      providers: [provideHttpClient(withInterceptors([sessionExpiryInterceptor])), provideHttpClientTesting()]
    });
    httpTestingController = TestBed.inject(HttpTestingController);
    deleteCookie = spyOn(TestBed.inject(CookieService), 'delete');
    spyOn(TestBed.inject(CookieService), 'set');
    login = jasmine.createSpyObj<TestAmazonLogin>('Amazon Login', ['authorize', 'retrieveToken', 'logout', 'setClientId']);
    previousAmazon = Object.getOwnPropertyDescriptor(window, 'amazon');
    Object.defineProperty(window, 'amazon', { configurable: true, value: { Login: login } });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    if (previousAmazon) {
      Object.defineProperty(window, 'amazon', previousAmazon);
    } else {
      Reflect.deleteProperty(window, 'amazon');
    }
    httpTestingController.verify();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should have as title My Zappi', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance.title).toEqual('My Zappi');
  });

  it('should render main content', () => {
    const fixture = TestBed.createComponent(AppComponent);
    spyOn(fixture.componentInstance, 'getCookie').and.returnValue('');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.content')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#session-expired-notice')).toBeNull();
  });

  it('shows welcome when a saved Amazon session cannot be read', () => {
    const fixture = TestBed.createComponent(AppComponent);
    spyOn(fixture.componentInstance, 'getCookie').and.returnValue('%not-a-session');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-logged-out-content')).not.toBeNull();
    expect(fixture.componentInstance.bearerToken).toBe('');
  });

  it('offers sign out without dashboard links while discovering devices and during hub setup', () => {
    const fixture = renderWithCachedSession();
    const page = fixture.nativeElement as HTMLElement;
    const logout = spyOn(fixture.componentInstance, 'logOut');
    const discovery = identifyAccount(fixture);

    expect(page.querySelector('[role="status"]')?.textContent).toContain('Loading your details');
    expect(page.querySelector('nav')).toBeNull();
    expect(page.querySelector('.logout-button')?.textContent).toContain('Sign out');

    discovery.flush([]);
    httpTestingController.expectOne({ method: 'GET', url: `${MYZAPPI_API}/account/summary` })
      .flush({ hubRegistered: false, myaccountRegistered: false });
    fixture.detectChanges();

    expect(page.querySelector('app-register-panel')).not.toBeNull();
    expect(page.querySelector('nav')).toBeNull();
    page.querySelector<HTMLButtonElement>('.logout-button')?.click();
    expect(logout).toHaveBeenCalledOnceWith();
  });

  it('links to all four registered dashboard sections on the same document', () => {
    const fixture = renderWithCachedSession();
    completeHubDiscovery(fixture);

    const page = fixture.nativeElement as HTMLElement;
    const links = Array.from(page.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Dashboard sections"] a[href]'));
    const sectionIds = ['dashboard-overview', 'dashboard-devices', 'dashboard-plans', 'dashboard-settings'];
    expect(links.length).toBe(sectionIds.length);
    links.forEach((link, index) => {
      const sectionId = sectionIds[index];
      const target = new URL(document.URL);
      target.hash = sectionId;
      expect(link.href).toBe(target.href);
      expect(page.querySelector(`section[id="${sectionId}"]`)).not.toBeNull();
    });
  });

  it('opens the dashboard when the deployed API does not have a session route', () => {
    const fixture = renderWithCachedSession();
    completeHubDiscovery(fixture, false);

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('#dashboard-overview')).not.toBeNull();
    expect(page.querySelector('[role="alert"]')).toBeNull();
    httpTestingController.expectNone(renewUrl);
  });

  it('uses Try again after a temporary session lookup error and opens against an older API', () => {
    const fixture = renderWithCachedSession();
    httpTestingController.expectOne(sessionUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    httpTestingController.expectNone(hubUrl);

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Couldn’t open your workspace');
    page.querySelector<HTMLButtonElement>('.workspace-startup button')!.click();
    completeHubDiscovery(fixture, false);

    expect(page.querySelector('#dashboard-overview')).not.toBeNull();
    expect(page.querySelector('.workspace-startup')).toBeNull();
  });

  it('keeps the draft accessible when an older API cannot reconnect the tab', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture, false);
    const { draft, nameInput, tariffs } = editTariff(fixture);

    tick(1_000);
    TestBed.tick();
    const overlay = document.querySelector<HTMLElement>('app-session-reauth-dialog')!;
    expect(overlay.textContent).toContain('Sign in again to open a fresh MyZappi session.');
    expect(overlay.querySelector('#reauth-amazon')).toBeNull();
    const keepDraft = overlay.querySelector<HTMLButtonElement>('#reauth-keep-draft')!;
    expect(keepDraft.textContent).toContain('Back to draft');
    keepDraft.click();
    flushMicrotasks();
    TestBed.tick();

    const page = fixture.nativeElement as HTMLElement;
    expect(document.querySelector('app-session-reauth-dialog')).toBeNull();
    expect(page.querySelector('.workspace-session-status')?.textContent).toContain('Your session has expired.');
    expect(page.querySelector(tariffNameSelector)).toBe(nameInput);
    expect(nameInput.value).toBe('Unsaved evening rate');
    expect(tariffs.draft).toBe(draft);
    tariffs.saveTariffs();
    httpTestingController.expectNone({ method: 'POST', url: tariffUrl });
    httpTestingController.expectNone(renewUrl);
    httpTestingController.expectNone(logoutUrl);
    expect(login.authorize).not.toHaveBeenCalled();

    tariffs.cancelEdit();
    expect(expectWorkspaceRecovery(fixture).querySelector('#workspace-session-reopen')?.textContent)
      .toContain('Sign in and reopen');
    httpTestingController.expectNone(logoutUrl);
    fixture.destroy();
  }));

  it('requires consent to leave a draft and retries cleanup before opening a fresh workspace', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');
    const { draft, nameInput, tariffs } = editTariff(fixture);

    tick(1_000);
    const overlay = expectLiveExpiryDialog();
    exchangeAmazonCode(fixture, overlay.querySelector<HTMLButtonElement>('#reauth-amazon')!)
      .flush(null, { status: 404, statusText: 'Not Found' });
    TestBed.tick();

    const reopen = overlay.querySelector<HTMLButtonElement>('#reauth-reopen')!;
    expect(overlay.textContent).toContain('Sign in again to open a fresh MyZappi session.');
    expect(reopen.textContent).toContain('Sign in and reopen');
    expect(overlay.querySelector('#reauth-confirm-reopen')).toBeNull();
    reopen.click();
    TestBed.tick();

    expect(overlay.textContent).toContain('Reopening will discard unsaved changes in this tab.');
    const confirmReopen = overlay.querySelector<HTMLButtonElement>('#reauth-confirm-reopen')!;
    expect(confirmReopen.textContent).toContain('Discard changes and sign in');
    expect(login.authorize).toHaveBeenCalledTimes(1);
    expect(login.logout).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);

    confirmReopen.click();
    expect(login.authorize).toHaveBeenCalledTimes(2);
    httpTestingController.expectNone(logoutUrl);
    receiveAmazonPopupToken();
    const cleanup = expectCookieOnlyLogout();
    expect(page.querySelector(tariffNameSelector)).toBe(nameInput);
    cleanup.flush(null, { status: 503, statusText: 'Unavailable' });
    TestBed.tick();

    expect(overlay.textContent).toContain('Your draft is still here.');
    expect(overlay.textContent).toContain('Reopening will discard unsaved changes in this tab.');
    expect(login.authorize).toHaveBeenCalledTimes(2);
    expect(page.querySelector(tariffNameSelector)).toBe(nameInput);
    expect(nameInput.value).toBe('Unsaved evening rate');
    expect(tariffs.draft).toBe(draft);

    const retry = overlay.querySelector<HTMLButtonElement>('#reauth-confirm-reopen')!;
    expect(retry.disabled).toBeFalse();
    retry.click();
    expect(login.authorize).toHaveBeenCalledTimes(3);
    httpTestingController.expectNone(logoutUrl);
    receiveAmazonPopupToken();
    expectCookieOnlyLogout().flush(null, { status: 204, statusText: 'No Content' });
    TestBed.tick();
    flushMicrotasks();
    fixture.detectChanges();

    expect(TestBed.inject(MatDialog).openDialogs).toEqual([]);
    expect(page.querySelector(tariffNameSelector)).toBeNull();
    completeHubDiscovery(fixture, true, `Bearer ${renewedToken}`);

    expect(page.querySelector('#dashboard-overview')).not.toBeNull();
    expect(page.querySelector('app-logged-in-content')).not.toBe(workspace);
    expect(page.querySelector(tariffNameSelector)).toBeNull();
    fixture.destroy();
  }));

  it('opens a fresh workspace after a missing renewal route without replaying old requests', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');
    const http = TestBed.inject(HttpClient);
    const summaryUrl = `${MYZAPPI_API}/energy-summary`;
    const schedulesUrl = `${MYZAPPI_API}/schedules`;
    const oldReadReceived = jasmine.createSpy('old read received');
    const oldWriteRejected = jasmine.createSpy('old write rejected');

    tick(1_000);
    const recovery = expectWorkspaceRecovery(fixture);
    http.get(summaryUrl, myzappiOptions(bearerToken)).subscribe({ next: oldReadReceived, error: () => {} });
    http.post(schedulesUrl, {}, myzappiOptions(bearerToken)).subscribe({ error: oldWriteRejected });
    expect(oldWriteRejected).toHaveBeenCalledTimes(1);
    httpTestingController.expectNone(summaryUrl);
    httpTestingController.expectNone(schedulesUrl);
    exchangeAmazonCode(fixture, recovery.querySelector<HTMLButtonElement>('#workspace-session-sign-in')!)
      .flush(null, { status: 404, statusText: 'Not Found' });

    expect(expectWorkspaceRecovery(fixture)).toBe(recovery);
    expect(recovery.querySelector('#workspace-session-sign-in')).toBeNull();
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    httpTestingController.expectNone(logoutUrl);

    const reopen = recovery.querySelector<HTMLButtonElement>('#workspace-session-reopen')!;
    expect(reopen.textContent).toContain('Sign in and reopen');
    reopen.click();
    expect(login.authorize).toHaveBeenCalledTimes(2);
    httpTestingController.expectNone(logoutUrl);
    receiveAmazonPopupToken();
    const cleanup = expectCookieOnlyLogout();
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    cleanup.flush(null, { status: 204, statusText: 'No Content' });
    TestBed.tick();
    flushMicrotasks();
    fixture.detectChanges();
    completeHubDiscovery(fixture, true, `Bearer ${renewedToken}`);

    expect(page.querySelector('app-logged-in-content')).not.toBe(workspace);
    expect(page.querySelector('#dashboard-overview')).not.toBeNull();
    expect(oldReadReceived).not.toHaveBeenCalled();
    httpTestingController.expectNone(summaryUrl);
    httpTestingController.expectNone(schedulesUrl);
    fixture.destroy();
  }));

  it('retries reopening after a cleanup error and opens against an older API after cleanup returns 401', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture, false);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');

    tick(1_000);
    const recovery = expectWorkspaceRecovery(fixture);
    expect(recovery.querySelector('#workspace-session-sign-in')).toBeNull();
    expect(recovery.querySelector('#workspace-session-reopen')?.textContent).toContain('Sign in and reopen');

    recovery.querySelector<HTMLButtonElement>('#workspace-session-reopen')!.click();
    expect(login.authorize).toHaveBeenCalledTimes(1);
    httpTestingController.expectNone(logoutUrl);
    receiveAmazonPopupToken();
    const cleanup = expectCookieOnlyLogout();
    cleanup.flush(null, { status: 503, statusText: 'Unavailable' });
    expect(expectWorkspaceRecovery(fixture)).toBe(recovery);

    expect(recovery.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(login.authorize).toHaveBeenCalledTimes(1);
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    const retry = recovery.querySelector<HTMLButtonElement>('#workspace-session-reopen')!;
    expect(retry.disabled).toBeFalse();
    retry.click();
    expect(login.authorize).toHaveBeenCalledTimes(2);
    httpTestingController.expectNone(logoutUrl);
    receiveAmazonPopupToken();
    expectCookieOnlyLogout().flush(null, { status: 401, statusText: 'Unauthorized' });
    TestBed.tick();
    flushMicrotasks();
    fixture.detectChanges();
    completeHubDiscovery(fixture, false, `Bearer ${renewedToken}`);

    expect(page.querySelector('app-logged-in-content')).not.toBe(workspace);
    expect(page.querySelector('#dashboard-overview')).not.toBeNull();
    httpTestingController.expectNone(renewUrl);
    httpTestingController.expectNone(sessionUrl);
    httpTestingController.expectNone(hubUrl);
    httpTestingController.expectNone(logoutUrl);
    fixture.destroy();
  }));

  it('keeps the paused workspace after cancelling reopen or receiving an invalid Amazon callback', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture, false);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');

    tick(1_000);
    const recovery = expectWorkspaceRecovery(fixture);
    recovery.querySelector<HTMLButtonElement>('#workspace-session-reopen')!.click();
    const completeCancelledAttempt = popupAuthorizationCallback();
    fixture.detectChanges();
    recovery.querySelector<HTMLButtonElement>('#workspace-session-cancel')!.click();
    completeCancelledAttempt('late-test-authorization-code');
    fixture.detectChanges();

    expect(login.retrieveToken).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);
    const retry = recovery.querySelector<HTMLButtonElement>('#workspace-session-reopen')!;
    expect(retry.disabled).toBeFalse();
    retry.click();
    popupAuthorizationCallback()('test-authorization-code', 'mismatched-state');

    expect(expectWorkspaceRecovery(fixture)).toBe(recovery);
    expect(recovery.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    expect(login.retrieveToken).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);
    httpTestingController.expectNone(sessionUrl);
    fixture.destroy();
  }));

  it('offers draft recovery before a full sign-in when a tariff draft was opened after live updates paused', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture, false);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');

    tick(1_000);
    expectWorkspaceRecovery(fixture);
    const { draft, nameInput, tariffs } = editTariff(fixture);
    const options = page.querySelector<HTMLButtonElement>('.workspace-session-status button')!;
    expect(options.textContent).toContain('Sign-in options');
    options.click();
    TestBed.tick();

    const overlay = document.querySelector('app-session-reauth-dialog');
    expect(overlay?.textContent).toContain('Sign in again to open a fresh MyZappi session.');
    expect(page.querySelector('.workspace-session-recovery')).toBeNull();
    overlay!.querySelector<HTMLButtonElement>('#reauth-keep-draft')!.click();
    flushMicrotasks();
    TestBed.tick();

    expect(document.querySelector('app-session-reauth-dialog')).toBeNull();
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    expect(page.querySelector(tariffNameSelector)).toBe(nameInput);
    expect(nameInput.value).toBe('Unsaved evening rate');
    expect(tariffs.draft).toBe(draft);
    expect(login.authorize).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);
    fixture.destroy();
  }));

  it('opens the dashboard when Amazon returns from a recovery redirect started by the previous version', () => {
    const startingUrl = window.location.href;
    const historyState = window.history.state;
    const redirectState = 'myzappi-recovery.test-reopen';
    spyOn(Storage.prototype, 'getItem').and.callThrough().withArgs('myzappi-amazon-redirect-state').and.returnValue(redirectState);
    const callback = new URL(startingUrl);
    callback.searchParams.set('code', 'test-reopen-code');
    callback.searchParams.set('state', redirectState);
    window.history.replaceState(historyState, '', callback);

    try {
      const fixture = TestBed.createComponent(AppComponent);
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Opening your workspace');
      httpTestingController.expectNone(sessionUrl);

      const [code, onToken] = login.retrieveToken.calls.mostRecent().args;
      expect(code).toBe('test-reopen-code');
      expect(new URL(window.location.href).searchParams.has('code')).toBeFalse();
      onToken({ access_token: renewedToken, expires_in: 3600 });

      const session = httpTestingController.expectOne({ method: 'GET', url: sessionUrl });
      expect(session.request.headers.get('Authorization')).toBe(`Bearer ${renewedToken}`);
      session.flush(null, { status: 404, statusText: 'Not Found' });
      fixture.detectChanges();
      const discovery = httpTestingController.expectOne({ method: 'GET', url: hubUrl });
      expect(discovery.request.headers.get('Authorization')).toBe(`Bearer ${renewedToken}`);
      discovery.flush([device]);
      fixture.detectChanges();
      httpTestingController.expectOne(tariffUrl).flush({ currency: 'EUR', tariffs: [] });
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('#dashboard-overview')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.workspace-session-recovery')).toBeNull();
    } finally {
      window.history.replaceState(historyState, '', startingUrl);
    }
  });

  it('shows expiry for a stale cached Amazon session and waits for cleanup before allowing sign-in', () => {
    const fixture = renderWithCachedSession(0);

    expectColdExpiryNotice(fixture, true);
    expect(deleteCookie).toHaveBeenCalledWith('amazon_Login_state_cache', '/');
    httpTestingController.expectNone(sessionUrl);
    httpTestingController.expectNone(hubUrl);
    const cleanup = expectCookieOnlyLogout();
    cleanup.flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expectColdExpiryNotice(fixture, false);
  });

  it('reauthenticates at the Amazon deadline without replacing the workspace, rate draft or open rule editor', fakeAsync(() => {
    const fixture = renderWithCachedSession(Date.now() + 1_000);
    completeHubDiscovery(fixture);
    const workspace = fixture.nativeElement.querySelector('app-logged-in-content');
    const { draft, nameInput, tariffs } = editTariff(fixture);
    const rule = TestBed.inject(MatDialog).open<AutomationDialogComponent, AutomationDialogData>(AutomationDialogComponent, {
      ariaLabelledBy: 'automation-dialog-title',
      disableClose: true,
      data: {
        bearerToken,
        hubDetails: [device],
        options: {
          predicates: [{ type: 'ENERGY_EXPORTING_KW', valueType: 'DECIMAL', requiresTarget: false }],
          operators: ['GREATER_THAN'],
          actions: [{ type: 'setChargeMode', valueType: 'ENUM', deviceClass: 'ZAPPI', allowedValues: ['ECO_PLUS'] }]
        }
      }
    });
    const ruleClosed = jasmine.createSpy('rule editor closed');
    rule.afterClosed().subscribe(ruleClosed);
    rule.componentInstance.onPredicateValueChange(4.5);
    TestBed.tick();
    flushMicrotasks();
    const ruleInput = document.querySelector<HTMLInputElement>('app-automation-dialog #predicate-value')!;
    tick(999);
    expect(document.querySelector('#reauth-amazon')).toBeNull();
    ruleInput.focus();
    expect(document.activeElement).toBe(ruleInput);

    tick(1);
    const overlay = expectLiveExpiryDialog();
    flushMicrotasks();
    expect(overlay.contains(document.activeElement)).toBeTrue();
    expect(fixture.nativeElement.querySelector('app-logged-in-content')).toBe(workspace);
    expect(tariffs.draft).toBe(draft);
    expect(ruleClosed).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);
    exchangeAmazonCode(fixture, overlay.querySelector<HTMLButtonElement>('#reauth-amazon')!)
      .flush(null, { status: 204, statusText: 'No Content' });
    flushMicrotasks();
    fixture.detectChanges();

    expect(document.querySelector('#reauth-amazon')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-logged-in-content')).toBe(workspace);
    expect(fixture.nativeElement.querySelector(tariffNameSelector)).toBe(nameInput);
    expect(nameInput.value).toBe('Unsaved evening rate');
    expect(tariffs.draft).toBe(draft);
    expect(rule.componentInstance.predicate.value).toBe('4.5');
    expect(document.activeElement).toBe(ruleInput);
    expect(TestBed.inject(MatDialog).openDialogs).toContain(rule);
    expect(ruleClosed).not.toHaveBeenCalled();
    expect(fixture.componentInstance.bearerToken).toBe(bearerToken);
    httpTestingController.expectNone(hubUrl);
    httpTestingController.expectNone(tariffUrl);
    rule.close();
    flushMicrotasks();
    fixture.destroy();
  }));

  it('keeps a rejected tariff draft and the overlay if renewal uses a different Amazon account', fakeAsync(() => {
    const fixture = renderWithCachedSession();
    completeHubDiscovery(fixture);
    const { draft, nameInput, tariffs } = editTariff(fixture);
    const saved = spyOn(tariffs.tariffChangeEvent, 'emit');

    tariffs.saveTariffs();
    httpTestingController.expectOne({ method: 'POST', url: tariffUrl })
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    const overlay = expectLiveExpiryDialog();
    expect(tariffs.saving).toBeFalse();
    expect(saved).not.toHaveBeenCalled();
    expect(tariffs.draft).toBe(draft);

    exchangeAmazonCode(fixture, overlay.querySelector<HTMLButtonElement>('#reauth-amazon')!)
      .flush(null, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(expectLiveExpiryDialog()).toBe(overlay);
    expect(overlay.querySelector('[role="alert"]')?.textContent?.toLowerCase()).toContain('account');
    expect(fixture.nativeElement.querySelector(tariffNameSelector)).toBe(nameInput);
    expect(nameInput.value).toBe('Unsaved evening rate');
    expect(saved).not.toHaveBeenCalled();
    httpTestingController.expectNone({ method: 'POST', url: tariffUrl });
    httpTestingController.expectNone(logoutUrl);
    TestBed.inject(MatDialog).closeAll();
    flushMicrotasks();
    fixture.destroy();
  }));

  it('ignores a late Amazon callback after cancelling sign-in and keeps inline recovery available', () => {
    const fixture = renderWithCachedSession();
    completeHubDiscovery(fixture);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');
    const summaryUrl = `${MYZAPPI_API}/energy-summary`;
    TestBed.inject(HttpClient).get(summaryUrl, myzappiOptions(bearerToken)).subscribe();
    httpTestingController.expectOne({ method: 'GET', url: summaryUrl })
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    const recovery = expectWorkspaceRecovery(fixture);
    const signIn = recovery.querySelector<HTMLButtonElement>('#workspace-session-sign-in')!;
    signIn.click();
    fixture.detectChanges();
    expect(signIn.disabled).toBeTrue();
    const completeAuthorization = popupAuthorizationCallback();
    recovery.querySelector<HTMLButtonElement>('#workspace-session-cancel')!.click();
    completeAuthorization('late-test-authorization-code');

    expect(expectWorkspaceRecovery(fixture)).toBe(recovery);
    expect(signIn.disabled).toBeFalse();
    expect(recovery.querySelector('#workspace-session-cancel')).toBeNull();
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    expect(login.retrieveToken).not.toHaveBeenCalled();
    httpTestingController.expectNone(renewUrl);
    httpTestingController.expectNone(logoutUrl);
  });

  it('resumes protected reads with the renewed bearer and never replays a write', fakeAsync(() => {
    const fixture = renderWithCachedSession();
    completeHubDiscovery(fixture);
    const page = fixture.nativeElement as HTMLElement;
    const workspace = page.querySelector('app-logged-in-content');
    const http = TestBed.inject(HttpClient);
    const summaryUrl = `${MYZAPPI_API}/energy-summary`;
    const schedulesUrl = `${MYZAPPI_API}/schedules`;
    const usageUrl = `${MYZAPPI_API}/energy-usage`;
    const summaryReceived = jasmine.createSpy('summary received');
    const usageReceived = jasmine.createSpy('usage received');
    const writeRejected = jasmine.createSpy<(error: HttpErrorResponse) => void>('write rejected');
    const blockedWrite = jasmine.createSpy<(error: HttpErrorResponse) => void>('blocked write');

    http.get(summaryUrl, myzappiOptions(bearerToken)).subscribe(summaryReceived);
    http.post(schedulesUrl, {}, myzappiOptions(bearerToken)).subscribe({ error: writeRejected });
    const summary = httpTestingController.expectOne({ method: 'GET', url: summaryUrl });
    const write = httpTestingController.expectOne({ method: 'POST', url: schedulesUrl });
    summary.flush(null, { status: 401, statusText: 'Unauthorized' });
    write.flush(null, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();

    const recovery = expectWorkspaceRecovery(fixture);
    expect(page.querySelectorAll('#workspace-session-sign-in').length).toBe(1);
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    expect(writeRejected).toHaveBeenCalledTimes(1);
    http.get(usageUrl, myzappiOptions(bearerToken)).subscribe(usageReceived);
    http.post(schedulesUrl, {}, myzappiOptions(bearerToken)).subscribe({ error: blockedWrite });
    expect(blockedWrite).toHaveBeenCalledTimes(1);
    httpTestingController.expectNone(summaryUrl);
    httpTestingController.expectNone(usageUrl);
    httpTestingController.expectNone(schedulesUrl);

    exchangeAmazonCode(fixture, recovery.querySelector<HTMLButtonElement>('#workspace-session-sign-in')!)
      .flush(null, { status: 204, statusText: 'No Content' });
    flushMicrotasks();
    fixture.detectChanges();
    for (const url of [summaryUrl, usageUrl]) {
      const retried = httpTestingController.expectOne({ method: 'GET', url });
      expect(retried.request.headers.get('Authorization')).toBe(`Bearer ${renewedToken}`);
      expect(retried.request.withCredentials).toBeTrue();
      retried.flush({ ready: true });
    }

    expect(summaryReceived).toHaveBeenCalledOnceWith({ ready: true });
    expect(usageReceived).toHaveBeenCalledOnceWith({ ready: true });
    expect(page.querySelector('.workspace-session-recovery')).toBeNull();
    expect(page.querySelector('app-logged-in-content')).toBe(workspace);
    expect(TestBed.inject(MatDialog).openDialogs).toEqual([]);
    httpTestingController.expectNone(hubUrl);
    httpTestingController.expectNone(schedulesUrl);
    fixture.destroy();
  }));

  it('leaves the newer cached Amazon session alone when the previous dashboard expires on window focus', () => {
    const expiration = Date.now() + 60_000;
    const fixture = renderWithCachedSession(expiration);
    completeHubDiscovery(fixture);
    (fixture.componentInstance.getCookie as jasmine.Spy).and.returnValue(encodeURIComponent(JSON.stringify({
      access_token: 'other-tab-test-access-token',
      expiration_date: expiration + 60_000
    })));
    spyOn(Date, 'now').and.returnValue(expiration + 1);

    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();

    const recovery = expectWorkspaceRecovery(fixture);
    expect(recovery.querySelector('#workspace-session-sign-in')).not.toBeNull();
    expect(deleteCookie).not.toHaveBeenCalled();
    expect(login.logout).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);
  });

  it('does not lock the workspace after a 401 from a lookalike origin', () => {
    const fixture = renderWithCachedSession();
    completeHubDiscovery(fixture);
    const externalUrl = 'https://api.myzappiunofficial.com.example.test/status';
    const rejected = jasmine.createSpy('external request failed');
    TestBed.inject(HttpClient).get(externalUrl, myzappiOptions('Bearer external-token')).subscribe({ error: rejected });
    const request = httpTestingController.expectOne({ method: 'GET', url: externalUrl });
    expect(request.request.headers.get('Authorization')).toBe('Bearer external-token');
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();

    expect(rejected).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('app-logged-in-content')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.workspace-session-recovery')).toBeNull();
    expect(document.querySelector('#reauth-amazon')).toBeNull();
    expect(deleteCookie).not.toHaveBeenCalled();
    httpTestingController.expectNone(logoutUrl);
  });

  function renderWithCachedSession(expiration = Date.now() + 60_000): ComponentFixture<AppComponent> {
    const fixture = TestBed.createComponent(AppComponent);
    spyOn(fixture.componentInstance, 'getCookie').and.returnValue(encodeURIComponent(JSON.stringify({
      access_token: 'test-access-token',
      expiration_date: expiration
    })));
    fixture.detectChanges();
    return fixture;
  }

  function identifyAccount(fixture: ComponentFixture<AppComponent>, sessionRouteAvailable = true, authorization = bearerToken) {
    expect(fixture.nativeElement.querySelector('app-logged-in-content')).toBeNull();
    httpTestingController.expectNone(hubUrl);
    const identity = httpTestingController.expectOne({ method: 'GET', url: sessionUrl });
    expect(identity.request.headers.get('Authorization')).toBe(authorization);
    expect(identity.request.withCredentials).toBeTrue();
    if (sessionRouteAvailable) {
      identity.flush({ accountId });
    } else {
      identity.flush(null, { status: 404, statusText: 'Not Found' });
    }
    fixture.detectChanges();
    const discovery = httpTestingController.expectOne({ method: 'GET', url: hubUrl });
    expect(discovery.request.headers.get('Authorization')).toBe(authorization);
    return discovery;
  }

  function completeHubDiscovery(fixture: ComponentFixture<AppComponent>, sessionRouteAvailable = true, authorization = bearerToken): void {
    identifyAccount(fixture, sessionRouteAvailable, authorization).flush([device]);
    fixture.detectChanges();
    httpTestingController.expectOne({ method: 'GET', url: tariffUrl }).flush({
      currency: 'EUR', tariffs: [{ name: 'All day', start: '00:00', end: '00:00', importCostPerKwh: 0.35, exportCostPerKwh: 0.2 }]
    });
    fixture.detectChanges();
  }

  function editTariff(fixture: ComponentFixture<AppComponent>) {
    const tariffs: TariffPanelComponent = fixture.debugElement.query(By.directive(TariffPanelComponent)).componentInstance;
    tariffs.beginEdit();
    fixture.detectChanges();
    flushMicrotasks();
    const nameInput = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(tariffNameSelector)!;
    nameInput.value = 'Unsaved evening rate';
    nameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(tariffs.draft?.tariffs[0].name).toBe('Unsaved evening rate');
    return { draft: tariffs.draft, nameInput, tariffs };
  }

  function expectColdExpiryNotice(fixture: ComponentFixture<AppComponent>, signingInDisabled: boolean): void {
    const page = fixture.nativeElement as HTMLElement;
    const notice = page.querySelector('#session-expired-notice[role="alert"]');
    const signIn = page.querySelector<HTMLButtonElement>('#LoginWithAmazon');
    expect(notice?.textContent).toContain('Your Amazon session has expired.');
    expect(signIn?.disabled).toBe(signingInDisabled);
    expect(page.querySelector('app-logged-in-content')).toBeNull();
    expect(fixture.componentInstance.bearerToken).toBe('');
  }

  function expectLiveExpiryDialog(): HTMLElement {
    // Material attaches its dialogs to the application, outside the component fixture.
    TestBed.tick();
    const overlay = document.querySelector<HTMLButtonElement>('#reauth-amazon')?.closest<HTMLElement>('[role="dialog"]');
    expect(overlay?.textContent).toContain('Your Amazon session has expired');
    expect(overlay?.getAttribute('aria-modal')).toBe('true');
    return overlay!;
  }

  function expectWorkspaceRecovery(fixture: ComponentFixture<AppComponent>): HTMLElement {
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const recovery = page.querySelector<HTMLElement>('.workspace-session-recovery');
    expect(recovery?.querySelector('#workspace-session-title')?.textContent).toContain('Your Amazon session has expired');
    expect(recovery?.querySelector('[role="status"]')?.textContent).toContain('Live updates are paused');
    expect(TestBed.inject(MatDialog).openDialogs).toEqual([]);
    return recovery!;
  }

  function expectCookieOnlyLogout() {
    const cleanup = httpTestingController.expectOne({ method: 'GET', url: logoutUrl });
    expect(cleanup.request.withCredentials).toBeTrue();
    expect(cleanup.request.headers.has('Authorization')).toBeFalse();
    return cleanup;
  }

  function popupAuthorizationCallback(): (code: string, returnedState?: string) => void {
    const [options, onAuthorized] = login.authorize.calls.mostRecent().args;
    expect(options).toEqual(jasmine.objectContaining({ popup: true, pkce: true, interactive: 'always' }));
    expect(options.state).toBeTruthy();
    if (typeof onAuthorized !== 'function') {
      throw new Error('Expected a callback for Amazon popup sign-in.');
    }
    return (code, returnedState = options.state) => onAuthorized({ code, state: returnedState });
  }

  function receiveAmazonPopupToken(): void {
    popupAuthorizationCallback()('test-authorization-code');
    const [code, onToken] = login.retrieveToken.calls.mostRecent().args;
    expect(code).toBe('test-authorization-code');
    onToken({ access_token: renewedToken, expires_in: 3600 });
  }

  function exchangeAmazonCode(fixture: ComponentFixture<AppComponent>, signIn: HTMLButtonElement) {
    signIn.click();
    receiveAmazonPopupToken();
    fixture.detectChanges();

    const renewal = httpTestingController.expectOne({ method: 'POST', url: renewUrl });
    expect(renewal.request.body).toEqual({ accountId });
    expect(renewal.request.headers.get('Authorization')).toBe(`Bearer ${renewedToken}`);
    expect(renewal.request.withCredentials).toBeTrue();
    return renewal;
  }
});
