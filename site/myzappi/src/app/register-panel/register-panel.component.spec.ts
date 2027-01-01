import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatStepper } from '@angular/material/stepper';
import { By } from '@angular/platform-browser';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { RegisterPanelComponent } from './register-panel.component';

describe('RegisterPanelComponent', () => {
  const hubUrl = 'https://api.myzappiunofficial.com/hub';
  let component: RegisterPanelComponent;
  let fixture: ComponentFixture<RegisterPanelComponent>;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [RegisterPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    httpTestingController = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RegisterPanelComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('bearerToken', 'Bearer test-session');
    fixture.detectChanges();
  });

  afterEach(() => httpTestingController.verify());

  it('requires both gateway fields and shows the API key while editing', async () => {
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const stepper: MatStepper = fixture.debugElement.query(By.directive(MatStepper)).componentInstance;
    const [continueFromSerial, continueFromKey] = page.querySelectorAll<HTMLButtonElement>('.mat-stepper-next');
    const serial = page.querySelector<HTMLInputElement>('#hub-serial')!;
    const key = page.querySelector<HTMLInputElement>('#hub-api-key')!;

    expect(continueFromSerial.disabled).toBeTrue();
    serial.value = '01234567';
    serial.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    continueFromSerial.click();
    fixture.detectChanges();

    expect(stepper.selectedIndex).toBe(1);
    expect(continueFromKey.disabled).toBeTrue();
    expect(key.type).toBe('text');
    key.value = 'test-gateway-key';
    key.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    continueFromKey.click();
    fixture.detectChanges();

    expect(stepper.selectedIndex).toBe(2);
    expect(page.textContent).not.toContain('test-gateway-key');
    expect(page.querySelector('iframe')).toBeNull();

    page.querySelectorAll<HTMLButtonElement>('.mat-stepper-previous')[1].click();
    fixture.detectChanges();

    expect(stepper.selectedIndex).toBe(1);
    expect(key.value).toBe('test-gateway-key');
  });

  it('does not submit blank or whitespace-only gateway fields', () => {
    component.serialNumberText = '01234567';
    component.apiKeyText = '  ';

    component.registerHub();

    httpTestingController.expectNone(hubUrl);
    expect(component.submitting).toBeFalse();
  });

  it('keeps credentials on failure, guards duplicate requests and clears the key after registration', () => {
    component.serialNumberText = ' 01234567 ';
    component.apiKeyText = ' test-gateway-key ';
    const registered = spyOn(component.registeredEvent, 'emit');

    component.registerHub();
    component.registerHub();

    const firstRequest = httpTestingController.expectOne({ method: 'POST', url: hubUrl });
    expect(firstRequest.request.headers.get('Authorization')).toBe('Bearer test-session');
    expect(firstRequest.request.withCredentials).toBeTrue();
    expect(firstRequest.request.body).toEqual({ serialNumber: '01234567', apiKey: 'test-gateway-key' });
    firstRequest.flush(null, { status: 409, statusText: 'Conflict' });

    expect(component.messageText).toContain('try again');
    expect(component.serialNumberText).toBe(' 01234567 ');
    expect(component.apiKeyText).toBe(' test-gateway-key ');
    expect(registered).not.toHaveBeenCalled();

    component.registerHub();
    httpTestingController.expectOne({ method: 'POST', url: hubUrl }).flush({});

    expect(component.messageText).toBe('');
    expect(component.apiKeyText).toBe('');
    expect(registered).toHaveBeenCalledTimes(1);
  });

  it('gives sign-in guidance when registration is unauthorized', () => {
    component.serialNumberText = '01234567';
    component.apiKeyText = 'test-gateway-key';

    component.registerHub();
    httpTestingController.expectOne({ method: 'POST', url: hubUrl })
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(component.messageText).toContain('Your session expired. Sign in again');
    expect(component.registrationComplete).toBeFalse();
  });
});
