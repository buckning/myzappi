import { ChangeDetectionStrategy, Component, DOCUMENT, inject, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { map, Subject, Subscription, timeout, timer } from 'rxjs';
import { ZappiSetChargeModeActionPanelComponent } from '../zappi-set-charge-mode-action-panel/zappi-set-charge-mode-action-panel.component';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';
import { MyZappiSession } from '../session-expiry.interceptor';
import { LOADING_READING, observeReading, StatusReading } from '../status-reading';

type ChargeMode = 'Eco+' | 'Eco' | 'Fast' | 'Stop';
interface DeviceStatus {
  mode: string;
  chargeAddedKwh: string;
  connectionStatus: string;
  chargeRateKw: number;
}
interface ModeRequest {
  mode: ChargeMode;
  phase: 'sending' | 'waiting' | 'delayed' | 'failed' | 'confirmed';
  confirmAfterRead: number;
}

@Component({
  selector: 'app-zappi-panel',
  templateUrl: './zappi-panel.component.html',
  styleUrls: ['./zappi-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class ZappiPanelComponent implements OnChanges, OnDestroy {
  @Input() serialNumber = '';
  @Input() bearerToken = '';
  @Input() active = true;

  readonly modes: readonly ChargeMode[] = ['Eco+', 'Eco', 'Fast', 'Stop'];
  readonly scheduleAction = ZappiSetChargeModeActionPanelComponent;
  protected readonly session = inject(MyZappiSession);
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly refresh = new Subject<void>();
  private subscriptions = new Subscription();
  private waitTimer?: Subscription;
  private readNumber = 0;

  reading: StatusReading<DeviceStatus & { readNumber: number }> = LOADING_READING;
  request: ModeRequest | null = null;
  animateConfirmation = false;

  get commandPending(): boolean {
    return this.request?.phase === 'sending' || this.request?.phase === 'waiting';
  }

  get isConnected(): boolean {
    return !!this.reading.value && ['EV_CONNECTED', 'WAITING_FOR_EV', 'READY_TO_CHARGE', 'CHARGING']
      .includes(this.reading.value.connectionStatus);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.active) {
      this.animateConfirmation = false;
    }
    if (!changes['serialNumber'] && !changes['bearerToken']) {
      return;
    }
    this.subscriptions.unsubscribe();
    this.subscriptions = new Subscription();
    this.reading = LOADING_READING;
    this.request = null;
    this.animateConfirmation = false;
    this.readNumber = 0;
    if (!this.serialNumber || !this.bearerToken) {
      return;
    }

    const url = this.statusUrl('status');
    const options = myzappiOptions(this.bearerToken);
    this.subscriptions.add(observeReading(() => {
      const readNumber = ++this.readNumber;
      return this.http.get<DeviceStatus>(url, options).pipe(map(status => ({ ...status, readNumber })));
    }, this.refresh, 15_000, this.session.paused$).subscribe(reading => {
      this.reading = reading;
      if (reading.state === 'paused') {
        this.animateConfirmation = false;
      }
      const request = this.request;
      if (reading.state === 'fresh' && reading.value && request &&
          (request.phase === 'waiting' || request.phase === 'delayed') &&
          reading.value.readNumber > request.confirmAfterRead && reading.value.mode === request.mode) {
        this.confirmMode(request);
      }
    }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  retry(): void {
    this.refresh.next();
  }

  changeMode(mode: ChargeMode): void {
    if (this.session.paused || !this.bearerToken || !this.reading.value || this.commandPending || this.reading.value.mode === mode) {
      return;
    }
    const request: ModeRequest = { mode, phase: 'sending', confirmAfterRead: this.readNumber };
    this.request = request;
    this.animateConfirmation = false;
    this.subscriptions.add(this.http.put<void>(this.statusUrl('mode'), { mode }, myzappiOptions(this.bearerToken))
      .pipe(timeout({ first: 20_000 }))
      .subscribe({
        next: () => {
          // A status request already in flight can still report the previous device state.
          request.confirmAfterRead = this.readNumber;
          request.phase = 'waiting';
          this.waitTimer?.unsubscribe();
          this.waitTimer = timer(45_000).subscribe(() => request.phase = 'delayed');
          this.subscriptions.add(this.waitTimer);
        },
        error: error => {
          request.phase = error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500
            ? 'failed' : 'delayed';
        }
      }));
  }

  private statusUrl(action: 'status' | 'mode'): string {
    return `${MYZAPPI_API}/devices/${encodeURIComponent(this.serialNumber)}/${action}`;
  }

  private confirmMode(request: ModeRequest): void {
    this.waitTimer?.unsubscribe();
    request.phase = 'confirmed';
    this.animateConfirmation = this.active && !this.document.hidden;
    if (this.animateConfirmation) {
      this.subscriptions.add(timer(540).subscribe(() => this.animateConfirmation = false));
    }
  }
}
