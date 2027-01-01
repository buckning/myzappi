import { ChangeDetectionStrategy, Component, DOCUMENT, Input, OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { EnergyCostResponse, EnergyUsageService } from '../energy-usage.service';

type CostState = 'loading' | 'ready' | 'no-tariffs' | 'error';

@Component({
  selector: 'app-energy-cost-panel',
  templateUrl: './energy-cost-panel.component.html',
  styleUrls: ['./energy-cost-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class EnergyCostPanelComponent implements OnChanges, OnDestroy {
  @Input() bearerToken: string | null = null;
  @Input() date = '';
  @Input() zoneId = '';
  @Input() tariffRevision = 0;
  @Input() today = false;
  @Input() readingsLoading = false;
  @Input() readingsAvailable: boolean | null = null;

  private readonly document = inject(DOCUMENT);
  private request?: Subscription;
  state: CostState = 'loading';
  cost: EnergyCostResponse | null = null;

  constructor(private readonly energyUsageService: EnergyUsageService) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['date'] || changes['zoneId'] || changes['tariffRevision'] || changes['bearerToken']) {
      this.loadCost();
    }
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  loadCost(): void {
    this.request?.unsubscribe();
    this.cost = null;
    this.state = 'loading';
    if (!this.date || !this.zoneId) {
      return;
    }

    this.request = this.energyUsageService.getEnergyCost(this.bearerToken, this.date, this.zoneId).subscribe({
      next: cost => {
        this.cost = cost;
        this.state = 'ready';
      },
      error: error => {
        this.state = error.status === 404 ? 'no-tariffs' : 'error';
      }
    });
  }

  get netAmount(): number {
    return Math.abs(this.cost?.totalCost ?? 0);
  }

  get netCaption(): string {
    const amount = this.cost?.totalCost ?? 0;
    const label = amount === 0 ? 'balance' : amount < 0 ? 'credit' : 'cost';
    return `Estimated net ${label}${this.today ? ' so far' : ''}`;
  }

  get hasVerifiedCost(): boolean {
    return this.cost !== null && this.readingsAvailable !== false &&
      (this.cost.totalCost !== 0 || this.readingsAvailable === true);
  }

  get settingsLink(): string {
    const url = new URL(this.document.URL);
    url.hash = 'dashboard-settings';
    return url.href;
  }
}
