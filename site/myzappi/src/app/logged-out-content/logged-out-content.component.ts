import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, Input, ViewChild } from '@angular/core';
import { amazonClientId } from '../amazon-login';

@Component({
    selector: 'app-logged-out-content',
    templateUrl: './logged-out-content.component.html',
    styleUrls: ['./logged-out-content.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class LoggedOutContentComponent {
  @Input() sessionExpired = false;
  @Input() preparingSignIn = false;
  @Input() recoveryError = '';
  @ViewChild('sessionNotice') private sessionNotice?: ElementRef<HTMLElement>;

  showWalkthrough = false;
  loginError = '';

  constructor() {
    afterNextRender({ write: () => this.sessionNotice?.nativeElement.focus() });
  }

  lwaLogin(): void {
    this.recoveryError = '';
    const login = window.amazon?.Login;
    if (!login) {
      this.loginError = 'Amazon sign-in is unavailable. Try again in a moment.';
      return;
    }

    this.loginError = '';
    try {
      login.setClientId(amazonClientId);
      login.authorize({
        scope: 'profile',
        scope_data: { profile: { essential: false } }
      }, 'https://www.myzappiunofficial.com');
    } catch {
      this.loginError = 'Amazon sign-in is unavailable. Try again in a moment.';
    }
  }
}
