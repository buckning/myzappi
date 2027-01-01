import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';
import { MyZappiSession } from '../session-expiry.interceptor';

import { LibbiPanelComponent } from './libbi-panel.component';

describe('LibbiPanelComponent', () => {
  let component: LibbiPanelComponent;
  let fixture: ComponentFixture<LibbiPanelComponent>;
  const api = 'https://api.myzappiunofficial.com';
  const battery = {
    stateOfChargePercentage: 68, stateDescription: 'Charging', chargeFromGridEnabled: false,
    energyTargetKWh: '8.0', energyTargetPercentage: '80', diversionAmountKW: '0.8'
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [LibbiPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(LibbiPanelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('gates schedules until account linking succeeds and preserves the draft for a retry', () => {
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('serialNumber', '30000001');
    fixture.componentRef.setInput('bearerToken', 'Bearer example');
    fixture.detectChanges();
    http.expectOne(`${api}/devices/30000001/status`).flush(battery);
    http.expectOne(`${api}/account/summary`).flush({ myaccountRegistered: false });
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Connect your myenergi account');
    expect(page.querySelector('app-inline-schedule-panel')).toBeNull();
    component.email = 'test@example.invalid';
    component.password = 'test-password';
    component.linkAccount();
    component.linkAccount();
    http.expectOne({ method: 'POST', url: `${api}/account/register` }).flush(null, { status: 400, statusText: 'Rejected' });
    expect(component.password).toBe('test-password');
    expect(component.accountError).toContain('Couldn’t link');

    component.linkAccount();
    http.expectOne({ method: 'POST', url: `${api}/account/register` }).flush(null);
    http.expectOne(`${api}/devices/30000001/status`).flush(battery);
    fixture.detectChanges();

    expect(component.password).toBe('');
    expect(page.querySelectorAll('app-inline-schedule-panel').length).toBe(3);
    http.verify();
  });

  it('continues editing the same linking draft while status readings pause and resume', () => {
    const http = TestBed.inject(HttpTestingController);
    const session = TestBed.inject(MyZappiSession);
    const statusUrl = `${api}/devices/30000001/status`;
    fixture.componentRef.setInput('serialNumber', '30000001');
    fixture.componentRef.setInput('bearerToken', 'Bearer example');
    fixture.detectChanges();
    http.expectOne(statusUrl).flush(battery);
    http.expectOne(`${api}/account/summary`).flush({ myaccountRegistered: false });
    component.email = 'test@example.invalid';
    component.password = 'test-password';

    session.pause();
    component.linkAccount();
    http.expectNone(`${api}/account/register`);
    expect(component.reading.state).toBe('paused');
    expect(component.reading.value?.stateOfChargePercentage).toBe(68);

    session.activate('Bearer renewed');
    http.expectOne(statusUrl).flush({ ...battery, stateOfChargePercentage: 70 });
    expect(component.reading.value?.stateOfChargePercentage).toBe(70);
    expect(component.email).toBe('test@example.invalid');
    expect(component.password).toBe('test-password');
    expect(component.accountState).toBe('unlinked');
    http.verify();
  });
});
