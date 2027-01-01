import { ChangeDetectionStrategy, Component, inject, Input, OnChanges, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { filter, finalize, Subject, Subscription, take } from 'rxjs';
import { LibbiSetChargeTargetActionPanelComponent } from '../libbi-set-charge-target-action-panel/libbi-set-charge-target-action-panel.component';
import { LibbiSetChargeFromGridActionPanelComponent } from '../libbi-set-charge-from-grid-action-panel/libbi-set-charge-from-grid-action-panel.component';
import { LibbiSetEnabledActionPanelComponent } from '../libbi-set-enabled-action-panel/libbi-set-enabled-action-panel.component';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';
import { MyZappiSession } from '../session-expiry.interceptor';
import { LOADING_READING, observeReading, StatusReading } from '../status-reading';

interface LibbiSummary {
  stateOfChargePercentage: number;
  stateDescription: string;
  chargeFromGridEnabled: boolean;
  energyTargetKWh: string;
  energyTargetPercentage: string;
  diversionAmountKW: string;
}

@Component({
  selector: 'app-libbi-panel',
  templateUrl: './libbi-panel.component.html',
  styleUrls: ['./libbi-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class LibbiPanelComponent implements OnChanges, OnDestroy {
  @Input() serialNumber = '';
  @Input() bearerToken = '';

  readonly chargeTargetAction = LibbiSetChargeTargetActionPanelComponent;
  readonly chargeFromGridAction = LibbiSetChargeFromGridActionPanelComponent;
  readonly enabledAction = LibbiSetEnabledActionPanelComponent;

  protected readonly session = inject(MyZappiSession);
  private readonly http = inject(HttpClient);
  private readonly refresh = new Subject<void>();
  private subscriptions = new Subscription();

  reading: StatusReading<LibbiSummary> = LOADING_READING;
  accountState: 'loading' | 'linked' | 'unlinked' | 'unavailable' = 'loading';
  email = '';
  password = '';
  linking = false;
  accountError = '';

  ngOnChanges(): void {
    this.subscriptions.unsubscribe();
    this.subscriptions = new Subscription();
    this.reading = LOADING_READING;
    this.accountState = 'loading';
    this.email = '';
    this.password = '';
    this.accountError = '';
    const bearerToken = this.bearerToken;
    if (this.serialNumber && bearerToken) {
      const url = `${MYZAPPI_API}/devices/${encodeURIComponent(this.serialNumber)}/status`;
      this.subscriptions.add(observeReading(
        () => this.http.get<LibbiSummary>(url, myzappiOptions(bearerToken)), this.refresh, undefined, this.session.paused$
      ).subscribe(reading => this.reading = reading));
      this.subscriptions.add(this.session.paused$.pipe(filter(paused => !paused), take(1))
        .subscribe(() => this.readAccount()));
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  readAccount(): void {
    if (!this.bearerToken || this.session.paused) {
      return;
    }
    this.accountState = 'loading';
    this.subscriptions.add(this.http.get<{ myaccountRegistered: boolean }>(`${MYZAPPI_API}/account/summary`, myzappiOptions(this.bearerToken))
      .subscribe({
        next: account => this.accountState = account.myaccountRegistered ? 'linked' : 'unlinked',
        error: () => this.accountState = 'unavailable'
      }));
  }

  retry(): void {
    this.refresh.next();
  }

  linkAccount(): void {
    const email = this.email.trim();
    if (this.session.paused || !email || !this.password || this.linking || this.accountState !== 'unlinked' || !this.bearerToken) {
      return;
    }
    this.linking = true;
    this.accountError = '';
    this.subscriptions.add(this.http.post(`${MYZAPPI_API}/account/register`,
      { email, password: this.password }, myzappiOptions(this.bearerToken))
      .pipe(finalize(() => this.linking = false))
      .subscribe({
        next: () => {
          this.password = '';
          this.accountState = 'linked';
          this.retry();
        },
        error: () => this.accountError = 'Couldn’t link your account. Check your email and password and try again.'
      }));
  }
}
