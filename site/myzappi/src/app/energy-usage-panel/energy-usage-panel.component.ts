import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild
} from '@angular/core';
import { Subscription } from 'rxjs';
import { EnergyUsageService } from '../energy-usage.service';
import { EnergyUsageReading, EnergyUsageResponse } from '../energyUsage.interface';
import { MyZappiSession } from '../session-expiry.interceptor';

const minuteMs = 60_000;
const powerFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
const tinyPowerFormat = new Intl.NumberFormat('en-GB', { maximumSignificantDigits: 2 });

@Component({
  selector: 'app-energy-usage-panel',
  templateUrl: './energy-usage-panel.component.html',
  styleUrls: ['./energy-usage-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class EnergyUsagePanelComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() bearerToken: string | null = null;
  @Input() tariffRevision = 0;
  @ViewChild('energyUsageCanvas') private energyUsageCanvas?: ElementRef<HTMLCanvasElement>;

  protected readonly session = inject(MyZappiSession);
  readonly zoneId = Intl.DateTimeFormat().resolvedOptions().timeZone;
  readonly axisGutter = 44;
  readonly plotRightPadding = 8;
  readonly chartSeries = [
    { label: 'Grid import', field: 'importedKW', total: 'imported', color: '#15438b', fillColor: '#b9cbea', direction: 1 },
    { label: 'Grid export', field: 'exportedKW', total: 'exported', color: '#08755d', fillColor: '#9fd1c3', direction: -1 },
    { label: 'Solar used on site', field: 'consumedKW', total: 'consumed', color: '#c74d00', fillColor: '#f4c5a7', direction: 1 }
  ] as const;
  selectedDate = this.toDateInputValue(new Date());
  energyUsage: EnergyUsageResponse | null = null;
  energyTotals: { imported: number; exported: number; consumed: number } | null = null;
  timeMarks: { label: string; position: number }[] = [];
  usageState: 'loading' | 'empty' | 'ready' | 'error' = 'loading';
  chartRendered = false;

  private request?: Subscription;
  private chart?: import('chart.js').Chart<'line'>;
  private readonly hiddenSeries = new Set<number>();

  constructor(private readonly energyUsageService: EnergyUsageService) {}

  ngAfterViewInit(): void {
    this.loadEnergyUsage();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['bearerToken'] && !changes['bearerToken'].firstChange) {
      this.loadEnergyUsage();
    }
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
    this.energyUsage = null;
    this.destroyChart();
  }

  setDate(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!this.session.paused && /^\d{4}-\d{2}-\d{2}$/.test(input.value) && input.value <= this.todayDate) {
      this.selectDay(input.value);
    } else {
      input.value = this.selectedDate;
    }
  }

  moveDay(days: number): void {
    if (this.session.paused) {
      return;
    }
    const nextDate = this.toDateInputValue(this.localDate(this.selectedDate, days));
    if (nextDate <= this.todayDate) {
      this.selectDay(nextDate);
    }
  }

  isTodaySelected(): boolean {
    return this.selectedDate === this.todayDate;
  }

  isSeriesVisible(index: number): boolean {
    return !this.hiddenSeries.has(index);
  }

  get allSeriesHidden(): boolean {
    return this.hiddenSeries.size === this.chartSeries.length;
  }

  toggleSeries(index: number): void {
    const visible = !this.isSeriesVisible(index);
    if (visible) {
      this.hiddenSeries.delete(index);
    } else {
      this.hiddenSeries.add(index);
    }
    this.chart?.setDatasetVisibility(index, visible);
    this.chart?.update('none');
  }

  loadEnergyUsage(): void {
    this.request?.unsubscribe();
    this.destroyChart();
    this.energyUsage = null;
    this.energyTotals = null;
    this.chartRendered = false;
    this.usageState = 'loading';

    const dayStart = this.localDate(this.selectedDate);
    const nextDay = this.localDate(this.selectedDate, 1);
    this.request = this.energyUsageService.getEnergyUsage(this.bearerToken, this.selectedDate, this.zoneId, 'minute')
      .subscribe({
        next: usage => {
          const readings = this.readingsInDay(usage.readings, dayStart.getTime(), nextDay.getTime());
          this.energyUsage = { ...usage, readings: Array.from(readings.values()) };
          this.usageState = readings.size > 0 ? 'ready' : 'empty';
          if (readings.size > 0) {
            this.energyTotals = this.sumEnergy(readings.values());
            this.timeMarks = this.createTimeMarks(dayStart, nextDay);
            void this.renderEnergyUsageChart(this.energyUsage, readings, dayStart.getTime(), nextDay.getTime());
          }
        },
        error: () => {
          this.usageState = 'error';
        }
      });
  }

  private selectDay(date: string): void {
    if (date !== this.selectedDate) {
      this.selectedDate = date;
      this.loadEnergyUsage();
    }
  }

  private readingsInDay(readings: EnergyUsageReading[], start: number, end: number): Map<number, EnergyUsageReading> {
    // Absolute minutes retain both samples when clocks repeat a local hour.
    const byMinute = new Map<number, EnergyUsageReading>();
    for (const reading of readings) {
      const minute = Math.floor(Date.parse(reading.timestamp) / minuteMs) * minuteMs;
      if (minute >= start && minute < end) {
        byMinute.set(minute, reading);
      }
    }
    return byMinute;
  }

  private sumEnergy(readings: Iterable<EnergyUsageReading>) {
    const totals = { imported: 0, exported: 0, consumed: 0 };
    for (const reading of readings) {
      totals.imported += reading.importedKWh;
      totals.exported += reading.exportedKWh;
      totals.consumed += reading.consumedKWh;
    }
    return totals;
  }

  private async renderEnergyUsageChart(
    usage: EnergyUsageResponse, readings: Map<number, EnergyUsageReading>, start: number, end: number
  ): Promise<void> {
    const canvas = this.energyUsageCanvas?.nativeElement;
    if (!canvas) {
      return;
    }
    try {
      const { Chart, registerables } = await import('chart.js');
      if (this.energyUsage !== usage) {
        return;
      }
      Chart.register(...registerables);

      const timestamps = Array.from({ length: (end - start) / minuteMs }, (_, index) => start + index * minuteMs);
      const timeOptions: Intl.DateTimeFormatOptions = {
        timeZone: this.zoneId, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
      };
      const clockWithOffset = new Intl.DateTimeFormat('en-GB', { ...timeOptions, timeZoneName: 'shortOffset' });
      const datasets = this.chartSeries.map((series, index) => {
        const data = timestamps.map(timestamp => {
          const reading = readings.get(timestamp);
          if (!reading) {
            return null;
          }
          const power = reading[series.field];
          return power === 0 ? 0 : series.direction * power;
        });
        return {
          label: series.label,
          data,
          hidden: !this.isSeriesVisible(index),
          // Draw solar over import where their readings overlap.
          order: this.chartSeries.length - index,
          borderColor: series.color,
          backgroundColor: series.fillColor,
          borderWidth: 3,
          pointBackgroundColor: series.color,
          pointBorderWidth: 0,
          // An observed minute between gaps needs a mark of its own.
          pointRadius: ({ dataIndex }: import('chart.js').ScriptableContext<'line'>) =>
            data[dataIndex] != null && data[dataIndex - 1] == null && data[dataIndex + 1] == null ? 2.75 : 0,
          fill: 'origin',
          spanGaps: false
        };
      });

      this.chart = new Chart(canvas, {
        type: 'line',
        data: { labels: timestamps, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          layout: { padding: { top: 7, right: this.plotRightPadding, bottom: 4 } },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            filler: { drawTime: 'beforeDatasetsDraw' },
            legend: { display: false },
            tooltip: {
              itemSort: (first, second) => first.datasetIndex - second.datasetIndex,
              callbacks: {
                title: ([point]) => point ? clockWithOffset.format(timestamps[point.dataIndex]) : '',
                label: point => {
                  const series = this.chartSeries[point.datasetIndex];
                  const power = series.direction * (point.parsed.y ?? 0);
                  return `${series.label}: ${this.formatPower(power)} kW`;
                }
              }
            }
          },
          scales: {
            x: { display: false },
            y: {
              beginAtZero: true,
              // Match the inset of the shared time labels beneath the canvas.
              afterFit: scale => { scale.width = this.axisGutter; },
              ticks: { color: '#506876', maxTicksLimit: 6, padding: 4 },
              grid: {
                tickLength: 0,
                color: context => context.tick.value === 0 ? '#677c8e' : '#e5edf2',
                lineWidth: context => context.tick.value === 0 ? 1.5 : 1
              }
            }
          }
        }
      });
      this.chartRendered = true;
    } catch {
      if (this.energyUsage === usage) {
        this.destroyChart();
        this.usageState = 'error';
      }
    }
  }

  private createTimeMarks(start: Date, end: Date): { label: string; position: number }[] {
    const span = end.getTime() - start.getTime();
    const marks = [0, 6, 12, 18].map(hour => {
      const time = new Date(start);
      time.setHours(hour, 0, 0, 0);
      return {
        label: `${String(time.getHours()).padStart(2, '0')}:00`,
        position: (time.getTime() - start.getTime()) / span * 100
      };
    });
    return [...marks, { label: '24:00', position: 100 }];
  }

  private formatPower(value: number): string {
    if (value === 0) {
      return '0';
    }
    return (Math.abs(value) < 0.01 ? tinyPowerFormat : powerFormat).format(value);
  }

  private destroyChart(): void {
    this.chart?.destroy();
    this.chart = undefined;
  }

  private localDate(value: string, offset = 0): Date {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day + offset);
  }

  private toDateInputValue(date: Date): string {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  get todayDate(): string {
    return this.toDateInputValue(new Date());
  }
}
