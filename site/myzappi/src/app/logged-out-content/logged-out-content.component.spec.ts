import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LoggedOutContentComponent } from './logged-out-content.component';

describe('LoggedOutContentComponent', () => {
  let component: LoggedOutContentComponent;
  let fixture: ComponentFixture<LoggedOutContentComponent>;
  let previousAmazon: PropertyDescriptor | undefined;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [LoggedOutContentComponent]
    });
    fixture = TestBed.createComponent(LoggedOutContentComponent);
    component = fixture.componentInstance;
    previousAmazon = Object.getOwnPropertyDescriptor(window, 'amazon');
    fixture.detectChanges();
  });

  afterEach(() => {
    if (previousAmazon) {
      Object.defineProperty(window, 'amazon', previousAmazon);
    } else {
      Reflect.deleteProperty(window, 'amazon');
    }
  });

  it('keeps the walkthrough unloaded until requested', () => {
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('iframe')).toBeNull();

    page.querySelector<HTMLButtonElement>('[aria-controls="welcome-video"]')!.click();

    expect(component.showWalkthrough).toBeTrue();
  });

  it('continues through Login with Amazon when the sign-in button is pressed', () => {
    const login = { setClientId: jasmine.createSpy('setClientId'), authorize: jasmine.createSpy('authorize') };
    Object.defineProperty(window, 'amazon', { value: { Login: login }, configurable: true });
    const page = fixture.nativeElement as HTMLElement;
    const signIn = page.querySelector<HTMLButtonElement>('#LoginWithAmazon')!;

    expect(signIn.textContent).toContain('Login with Amazon');
    signIn.click();

    expect(login.setClientId).toHaveBeenCalledTimes(1);
    expect(login.authorize).toHaveBeenCalledOnceWith({
      scope: 'profile', scope_data: { profile: { essential: false } }
    }, 'https://www.myzappiunofficial.com');
  });

  it('shows a retry message when Amazon sign-in is unavailable', () => {
    Object.defineProperty(window, 'amazon', { value: undefined, configurable: true });
    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('#LoginWithAmazon')!.click();
    fixture.detectChanges();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Try again');
  });
});
