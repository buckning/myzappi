import { ChangeDetectionStrategy, Component, DOCUMENT, inject, Input, OnChanges, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subject, Subscription } from 'rxjs';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';
import { MyZappiSession } from '../session-expiry.interceptor';
import { LOADING_READING, observeReading, StatusReading } from '../status-reading';

interface EddiStatus {
  diversionAmountKW: number;
  state: string;
  activeHeater: string;
  consumedThisSessionKWh: string;
}

@Component({
  selector: 'app-eddi-panel',
  templateUrl: './eddi-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class EddiPanelComponent implements OnChanges, OnDestroy {
  @Input() serialNumber = '';
  @Input() bearerToken: string | null = null;

  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly session = inject(MyZappiSession);
  private readonly refresh = new Subject<void>();
  private subscription?: Subscription;

  reading: StatusReading<EddiStatus> = LOADING_READING;

  get plansLink(): string {
    const url = new URL(this.document.URL);
    url.hash = 'dashboard-plans';
    return url.href;
  }

  ngOnChanges(): void {
    this.subscription?.unsubscribe();
    const bearerToken = this.bearerToken;
    this.reading = LOADING_READING;
    if (this.serialNumber && bearerToken) {
      const url = `${MYZAPPI_API}/devices/${encodeURIComponent(this.serialNumber)}/status`;
      this.subscription = observeReading(
        () => this.http.get<EddiStatus>(url, myzappiOptions(bearerToken)),
        this.refresh, 15_000, this.session.paused$
      ).subscribe(reading => this.reading = reading);
    }
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  retry(): void {
    this.refresh.next();
  }
}
