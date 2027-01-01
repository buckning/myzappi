import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';

interface TariffWindow {
  name: string;
  start: string;
  end: string;
  importCostPerKwh: number | null;
  exportCostPerKwh: number | null;
}

interface TariffData {
  currency: string;
  tariffs: TariffWindow[];
}

type Coverage = 'complete' | 'gap' | 'overlap' | 'invalid';

const TARIFF_URL = `${MYZAPPI_API}/tariff`;
const HALF_HOURS_PER_DAY = 48;

@Component({
  selector: 'app-tariff-panel',
  templateUrl: './tariff-panel.component.html',
  styleUrls: ['./tariff-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class TariffPanelComponent implements OnInit {
  @Input() bearerToken = '';
  @Output() readonly tariffChangeEvent = new EventEmitter<void>();

  readonly maxRateWindows = HALF_HOURS_PER_DAY;
  readonly coverageMessages: Record<Coverage, string> = {
    complete: 'All day covered',
    gap: 'Cover all 24 hours with rate windows.',
    overlap: 'Rate windows overlap. Give each half hour one rate.',
    invalid: 'Use half-hour boundaries. Equal start and end times are allowed only for an all-day rate at midnight.'
  };

  saved: TariffData | null = null;
  draft: TariffData | null = null;
  loading = false;
  saving = false;
  loadError = '';
  saveError = '';
  savedMessage = '';

  constructor(private readonly http: HttpClient, private readonly destroyRef: DestroyRef) {}

  ngOnInit(): void {
    this.readTariffs();
  }

  readTariffs(): void {
    if (this.loading) {
      return;
    }
    this.loading = true;
    this.loadError = '';
    this.http.get<TariffData>(TARIFF_URL, myzappiOptions(this.bearerToken))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: settings => {
          this.saved = settings.tariffs.length ? settings : null;
          this.loading = false;
        },
        error: (error: HttpErrorResponse) => {
          this.loading = false;
          if (error.status === 404) {
            this.saved = null;
          } else {
            this.loadError = 'Could not load your tariffs. Try again.';
          }
        }
      });
  }

  beginEdit(): void {
    this.savedMessage = '';
    this.draft = this.saved ? this.copySettings(this.saved)
      : { currency: 'EUR', tariffs: [{ ...this.emptyWindow(), start: '00:00', end: '00:00' }] };
  }

  cancelEdit(): void {
    if (this.saving) {
      return;
    }
    this.draft = null;
    this.saveError = '';
  }

  addWindow(): void {
    if (this.draft && !this.saving && this.draft.tariffs.length < this.maxRateWindows) {
      this.draft.tariffs.push(this.emptyWindow());
    }
  }

  removeWindow(index: number): void {
    if (!this.saving) {
      this.draft?.tariffs.splice(index, 1);
    }
  }

  canSave(coverage: Coverage): boolean {
    const settings = this.draft;
    return !!settings && !this.saving && coverage === 'complete' &&
      (settings.currency === 'EUR' || settings.currency === 'GBP') &&
      settings.tariffs.length <= this.maxRateWindows && settings.tariffs.every(rate =>
        rate.name.length <= 128 && this.isRate(rate.importCostPerKwh) && this.isRate(rate.exportCostPerKwh));
  }

  saveTariffs(): void {
    const draft = this.draft;
    if (!draft || !this.canSave(this.checkCoverage(draft.tariffs))) {
      return;
    }

    const settings = this.copySettings(draft);
    this.saving = true;
    this.saveError = '';
    this.http.post(TARIFF_URL, settings, myzappiOptions(this.bearerToken))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saved = settings;
          this.draft = null;
          this.saving = false;
          this.savedMessage = 'Tariffs saved.';
          this.tariffChangeEvent.emit();
        },
        error: (error: HttpErrorResponse) => {
          this.saving = false;
          this.saveError = error.status === 401 ? 'Your session expired. Sign in again to save your tariffs.'
            : 'Could not save your tariffs. Your edits are still here. Try again.';
        }
      });
  }

  checkCoverage(rates: TariffWindow[]): Coverage {
    const covered = Array<boolean>(HALF_HOURS_PER_DAY).fill(false);
    for (const rate of rates) {
      const start = this.halfHourAt(rate.start);
      const end = this.halfHourAt(rate.end);
      if (start === null || end === null || (start === end && start !== 0)) {
        return 'invalid';
      }

      // Midnight to midnight is an all-day rate. An earlier end belongs to the next day.
      const length = (end <= start ? end + HALF_HOURS_PER_DAY : end) - start;
      for (let offset = 0; offset < length; offset++) {
        const slot = (start + offset) % HALF_HOURS_PER_DAY;
        if (covered[slot]) {
          return 'overlap';
        }
        covered[slot] = true;
      }
    }
    return covered.every(Boolean) ? 'complete' : 'gap';
  }

  isAllDay(rate: TariffWindow): boolean {
    return this.normaliseMidnight(rate.start) === '00:00' && this.normaliseMidnight(rate.end) === '00:00';
  }

  private copySettings(settings: TariffData): TariffData {
    return {
      currency: settings.currency,
      tariffs: settings.tariffs.map(rate => ({
        ...rate,
        start: this.normaliseMidnight(rate.start),
        end: this.normaliseMidnight(rate.end)
      }))
    };
  }

  private emptyWindow(): TariffWindow {
    return { name: '', start: '', end: '', importCostPerKwh: null, exportCostPerKwh: null };
  }

  private isRate(value: number | null): boolean {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  private normaliseMidnight(time: string): string {
    return time === '24:00' ? '00:00' : time;
  }

  private halfHourAt(time: string): number | null {
    const match = /^([01]\d|2[0-3]):(00|30)$/.exec(this.normaliseMidnight(time));
    return match ? Number(match[1]) * 2 + Number(match[2]) / 30 : null;
  }
}
