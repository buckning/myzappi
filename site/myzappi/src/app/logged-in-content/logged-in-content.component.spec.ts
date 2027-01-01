import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { LoggedInContentComponent } from './logged-in-content.component';
import { Device } from '../device.interface';

describe('LoggedInContentComponent', () => {
  let component: LoggedInContentComponent;
  let fixture: ComponentFixture<LoggedInContentComponent>;
  let http: HttpTestingController;
  const hubUrl = 'https://api.myzappiunofficial.com';

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [LoggedInContentComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(LoggedInContentComponent);
    component = fixture.componentInstance;
    spyOn(component, 'getDeploymentDetails');
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should create', () => {
    fixture.detectChanges();

    expect(component).toBeTruthy();
  });

  it('shows account loading before mounting the registered dashboard', () => {
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Loading your details');
    expect(page.querySelector('app-register-panel')).toBeNull();
    expect(page.querySelector('#dashboard-overview')).toBeNull();
  });

  it('shows registration for an unregistered account', () => {
    component.registered = false;
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('app-register-panel')).not.toBeNull();
    expect(page.querySelector('#dashboard-overview')).toBeNull();
  });

  it('waits for discovery after registration before mounting the dashboard', () => {
    component.registered = false;
    component.loadingDevices = false;
    fixture.detectChanges();

    component.registeredEvent();
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Loading your details');
    expect(page.querySelector('#dashboard-overview')).toBeNull();
  });

  it('groups the existing panels into the registered dashboard sections', () => {
    renderRegisteredContent([
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' },
      { serialNumber: '20000001', deviceClass: 'LIBBI', tank1Name: '', tank2Name: '' },
      { serialNumber: '30000001', deviceClass: 'EDDI', tank1Name: '', tank2Name: '' }
    ]);

    const page = fixture.nativeElement as HTMLElement;
    const overview = page.querySelector('section#dashboard-overview');
    const devices = page.querySelector('section#dashboard-devices');
    const plans = page.querySelector('section#dashboard-plans');
    const settings = page.querySelector('section#dashboard-settings');
    const history = page.querySelector('app-energy-usage-panel');

    expect(page.querySelector('app-register-panel')).toBeNull();
    expect(overview?.querySelectorAll('app-energy-stats-panel').length).toBe(1);
    expect(devices?.querySelectorAll('app-zappi-panel, app-libbi-panel, app-eddi-panel').length).toBe(3);
    expect(devices && history && (devices.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING))
      .toBeTruthy();
    expect(plans?.querySelectorAll('app-schedules-panel').length).toBe(1);
    expect(plans?.querySelectorAll('app-automations-panel').length).toBe(1);
    expect(settings?.querySelectorAll('app-tariff-panel').length).toBe(1);
    expect(settings?.querySelectorAll('[data-testid="registered-devices-panel"]').length).toBe(1);
  });

  it('keeps the same device hosts when refreshed devices arrive in a different order', () => {
    const zappi: Device = { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' };
    const otherZappi: Device = { serialNumber: '10000002', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' };
    renderRegisteredContent([zappi, otherZappi]);

    const page = fixture.nativeElement as HTMLElement;
    const hosts = page.querySelectorAll('app-zappi-panel');
    expect(hosts.length).toBe(2);

    component.loadingDevices = true;
    fixture.detectChanges();
    expect(page.querySelector('app-zappi-panel')).toBe(hosts[0]);

    renderRegisteredContent([{ ...otherZappi }, { ...zappi }]);

    const reorderedHosts = page.querySelectorAll('app-zappi-panel');
    expect(reorderedHosts.length).toBe(2);
    expect(reorderedHosts[0]).toBe(hosts[1]);
    expect(reorderedHosts[1]).toBe(hosts[0]);
    expect(page.querySelectorAll('app-energy-usage-panel').length).toBe(1);
  });

  it('switches device views while keeping the original hosts mounted', () => {
    renderRegisteredContent([
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' },
      { serialNumber: '20000001', deviceClass: 'LIBBI', tank1Name: '', tank2Name: '' }
    ]);
    const page = fixture.nativeElement as HTMLElement;
    const zappi = page.querySelector('app-zappi-panel');
    const libbi = page.querySelector('app-libbi-panel');
    const picker = page.querySelectorAll<HTMLButtonElement>('.device-picker button');

    expect(zappi?.closest('.device-view')?.hasAttribute('hidden')).toBeFalse();
    expect(libbi?.closest('.device-view')?.hasAttribute('hidden')).toBeTrue();
    picker[1].click();
    fixture.detectChanges();

    expect(page.querySelector('app-zappi-panel')).toBe(zappi);
    expect(page.querySelector('app-libbi-panel')).toBe(libbi);
    expect(zappi?.closest('.device-view')?.hasAttribute('hidden')).toBeTrue();
    expect(libbi?.closest('.device-view')?.hasAttribute('hidden')).toBeFalse();
  });

  it('recognizes an empty registered hub and retains its settings', () => {
    (component.getDeploymentDetails as jasmine.Spy).and.callThrough();
    fixture.detectChanges();
    http.expectOne({ method: 'GET', url: `${hubUrl}/v2/hub` }).flush([]);
    http.expectOne({ method: 'GET', url: `${hubUrl}/account/summary` }).flush({ hubRegistered: true });
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('app-register-panel')).toBeNull();
    expect(page.querySelector('#dashboard-settings')).not.toBeNull();
    expect(page.textContent).toContain('No registered devices found');
  });

  it('retries discovery without registering again and only confirms after the read returns', () => {
    fixture.detectChanges();
    (component.getDeploymentDetails as jasmine.Spy).and.callThrough();
    component.registeredEvent();
    http.expectOne({ method: 'GET', url: `${hubUrl}/v2/hub` }).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('#discovery-title')).toBeNull();
    page.querySelector<HTMLButtonElement>('.workspace-loading button')?.click();
    http.expectOne({ method: 'GET', url: `${hubUrl}/v2/hub` }).flush([
      { serialNumber: '20000001', deviceClass: 'LIBBI', tank1Name: '', tank2Name: '' }
    ]);
    fixture.detectChanges();

    expect(page.querySelector('#discovery-title')?.textContent).toBe('Hub connected');
    expect(page.textContent).toContain('Found 1 device');
    http.expectNone({ method: 'POST', url: `${hubUrl}/hub` });
  });

  it('keeps the device list after disconnect failure and suppresses duplicate requests', () => {
    renderRegisteredContent([{ serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' }]);
    component.disconnectHub();
    component.disconnectHub();
    http.expectOne({ method: 'DELETE', url: `${hubUrl}/hub` }).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('app-zappi-panel')).not.toBeNull();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Couldn’t disconnect');
    expect(component.disconnecting).toBeFalse();
  });

  it('lists the registered devices in the Devices panel', () => {
    renderRegisteredContent([
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' },
      { serialNumber: '20000001', deviceClass: 'LIBBI', tank1Name: '', tank2Name: '' },
      { serialNumber: '30000001', deviceClass: 'EDDI', tank1Name: 'Hot water', tank2Name: '' }
    ]);

    const devicesPanel = fixture.nativeElement.querySelector('[data-testid="registered-devices-panel"]');

    expect(devicesPanel.textContent).toContain('Zappi');
    expect(devicesPanel.textContent).toContain('10000001');
    expect(devicesPanel.textContent).toContain('Libbi');
    expect(devicesPanel.textContent).toContain('20000001');
    expect(devicesPanel.textContent).toContain('Eddi');
    expect(devicesPanel.textContent).toContain('30000001');
    expect(devicesPanel.textContent).toContain('Hot water');
  });

  it('places the Devices panel after the Tariffs panel', () => {
    renderRegisteredContent([
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' }
    ]);

    const tariffPanel = fixture.nativeElement.querySelector('app-tariff-panel');
    const devicesPanel = fixture.nativeElement.querySelector('[data-testid="registered-devices-panel"]');

    expect(tariffPanel.compareDocumentPosition(devicesPanel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('uses dark text in registered device rows', () => {
    renderRegisteredContent([
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' }
    ]);

    const deviceType = fixture.nativeElement.querySelector('.registeredDeviceType');

    expect(getComputedStyle(deviceType).color).toBe('rgb(23, 45, 60)');
  });

  it('only shows the energy usage panel when a Zappi is registered', () => {
    renderRegisteredContent([
      { serialNumber: '20000001', deviceClass: 'LIBBI', tank1Name: '', tank2Name: '' },
      { serialNumber: '30000001', deviceClass: 'EDDI', tank1Name: '', tank2Name: '' }
    ]);
    expect(fixture.nativeElement.querySelector('app-energy-usage-panel')).toBeNull();

    renderRegisteredContent([
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' }
    ]);
    expect(fixture.nativeElement.querySelector('app-energy-usage-panel')).toBeTruthy();
  });

  function renderRegisteredContent(devices: Device[]): void {
    component.registered = true;
    component.devices = devices;
    component.loadingDevices = false;
    fixture.detectChanges();
  }
});
