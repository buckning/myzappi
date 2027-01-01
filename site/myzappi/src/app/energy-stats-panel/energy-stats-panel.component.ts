import { ChangeDetectionStrategy, Component, DestroyRef, inject, Input, OnChanges } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, Subscription } from 'rxjs';
import { EnergySummary } from '../energySummary.interface';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';
import { MyZappiSession } from '../session-expiry.interceptor';
import { LOADING_READING, observeReading, StatusReading } from '../status-reading';

@Component({
  selector: 'app-energy-stats-panel',
  templateUrl: './energy-stats-panel.component.html',
  styleUrls: ['./energy-stats-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class EnergyStatsPanelComponent implements OnChanges {
  @Input() bearerToken: string | null = null;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(MyZappiSession);
  private readonly refresh = new Subject<void>();
  private subscription?: Subscription;

  reading: StatusReading<EnergySummary> = LOADING_READING;

  ngOnChanges(): void {
    this.subscription?.unsubscribe();
    const bearerToken = this.bearerToken;
    this.reading = LOADING_READING;
    if (bearerToken) {
      this.subscription = observeReading(
        () => this.http.get<EnergySummary>(`${MYZAPPI_API}/energy-summary`, myzappiOptions(bearerToken)),
        this.refresh, 15_000, this.session.paused$
      ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(reading => this.reading = reading);
    }
  }

  retry(): void {
    this.refresh.next();
  }
}
