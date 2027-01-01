import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';

@Component({
  selector: 'app-register-panel',
  templateUrl: './register-panel.component.html',
  styleUrls: ['./register-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class RegisterPanelComponent {
  @Input() bearerToken = '';
  @Output() readonly registeredEvent = new EventEmitter<void>();

  serialNumberText = '';
  apiKeyText = '';
  submitting = false;
  messageText = '';
  registrationComplete = false;
  showWalkthrough = false;

  constructor(private readonly http: HttpClient, private readonly destroyRef: DestroyRef) {}

  get serialNumberValid(): boolean {
    return this.serialNumberText.trim().length > 0;
  }

  get apiKeyValid(): boolean {
    return this.apiKeyText.trim().length > 0;
  }

  registerHub(): void {
    if (this.submitting || this.registrationComplete || !this.serialNumberValid || !this.apiKeyValid) {
      return;
    }

    this.submitting = true;
    this.messageText = '';
    const body = { apiKey: this.apiKeyText.trim(), serialNumber: this.serialNumberText.trim() };

    this.http.post(`${MYZAPPI_API}/hub`, body, myzappiOptions(this.bearerToken))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.submitting = false;
          this.registrationComplete = true;
          this.apiKeyText = '';
          this.registeredEvent.emit();
        },
        error: (error: HttpErrorResponse) => {
          this.submitting = false;
          if (error.status === 401) {
            this.messageText = 'Your session expired. Sign in again to connect your hub.';
          } else if (error.status === 400 || error.status === 409) {
            this.messageText = 'Could not connect your hub. Check your gateway serial number and API key, then try again.';
          } else {
            this.messageText = 'Could not connect your hub right now. Try again in a moment.';
          }
        }
      });
  }
}
