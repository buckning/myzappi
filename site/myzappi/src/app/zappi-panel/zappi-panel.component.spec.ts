import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';
import { MyZappiSession } from '../session-expiry.interceptor';
import { ZappiPanelComponent } from './zappi-panel.component';

describe('ZappiPanelComponent', () => {
  const deviceUrl = 'https://api.myzappiunofficial.com/devices/10000001';
  let fixture: ComponentFixture<ZappiPanelComponent>;
  let component: ZappiPanelComponent;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [ZappiPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(ZappiPanelComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('waits for a new matching status read after the write is accepted', fakeAsync(() => {
    start();
    const first = readStatus();
    report(first, 'Eco');
    tick(15_000);
    const alreadyInFlight = readStatus();

    component.changeMode('Fast');
    const command = http.expectOne({ url: `${deviceUrl}/mode`, method: 'PUT' });
    expect(command.request.body).toEqual({ mode: 'Fast' });
    expect(component.reading.value?.mode).toBe('Eco');
    component.changeMode('Fast');
    http.expectNone(`${deviceUrl}/mode`);
    command.flush(null, { status: 202, statusText: 'Accepted' });
    expect(component.request?.phase).toBe('waiting');

    report(alreadyInFlight, 'Fast');
    expect(component.request?.phase).toBe('waiting');
    tick(15_000);
    report(readStatus(), 'Fast');
    expect(component.request?.phase).toBe('confirmed');
    expect(component.animateConfirmation).toBeFalse();

    fixture.destroy();
  }));

  it('releases the controls after rejection or a delayed device response', fakeAsync(() => {
    start();
    report(readStatus(), 'Eco');

    component.changeMode('Eco+');
    http.expectOne(`${deviceUrl}/mode`).flush(null, { status: 400, statusText: 'Bad Request' });
    expect(component.commandPending).toBeFalse();
    expect(component.request?.phase).toBe('failed');
    expect(component.reading.value?.mode).toBe('Eco');

    component.changeMode('Stop');
    http.expectOne(`${deviceUrl}/mode`).flush(null, { status: 202, statusText: 'Accepted' });
    tick(45_000);
    expect(component.commandPending).toBeFalse();
    expect(component.request?.phase).toBe('delayed');
    report(readStatus(), 'Stop');
    expect(component.request?.phase).toBe('confirmed');

    fixture.destroy();
  }));

  it('cancels reads when the device binding changes or the panel is destroyed', fakeAsync(() => {
    start();
    const original = readStatus();
    fixture.componentRef.setInput('serialNumber', '10000002');
    fixture.detectChanges();
    expect(original.cancelled).toBeTrue();
    const next = http.expectOne('https://api.myzappiunofficial.com/devices/10000002/status');
    fixture.destroy();
    expect(next.cancelled).toBeTrue();
    tick(30_000);
  }));

  it('keeps the last reading visible and blocks charge changes while the session is paused', fakeAsync(() => {
    start();
    report(readStatus(), 'Eco');
    const lastRead = component.reading.readAt;
    tick(15_000);
    const inFlight = readStatus();
    const session = TestBed.inject(MyZappiSession);

    session.pause();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(inFlight.cancelled).toBeTrue();
    expect(page.textContent).toContain('Updates paused. Showing the last available status.');
    expect(component.reading.value?.mode).toBe('Eco');
    expect(component.reading.readAt).toBe(lastRead);
    expect(Array.from(page.querySelectorAll<HTMLButtonElement>('.mode-options button'))
      .every(button => button.disabled)).toBeTrue();

    component.changeMode('Fast');
    tick(30_000);
    http.expectNone(`${deviceUrl}/mode`);
    http.expectNone(`${deviceUrl}/status`);

    session.activate('Bearer renewed');
    report(readStatus(), 'Eco+');
    expect(component.reading.value?.mode).toBe('Eco+');
    fixture.destroy();
  }));

  function start(): void {
    fixture.componentRef.setInput('serialNumber', '10000001');
    fixture.componentRef.setInput('bearerToken', 'Bearer example');
    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
  }

  function readStatus(): TestRequest {
    return http.expectOne({ url: `${deviceUrl}/status`, method: 'GET' });
  }

  function report(request: TestRequest, mode: string): void {
    request.flush({ mode, chargeAddedKwh: '7.4', connectionStatus: 'CHARGING', chargeRateKw: 2.1 });
  }
});
