import { CommonModule } from '@angular/common';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Chart } from 'chart.js';
import { COMMON_TESTING_IMPORTS } from 'src/app/testing/common-testing.module';
import { EnergyCostPanelComponent } from '../energy-cost-panel/energy-cost-panel.component';
import { EnergyUsageReading } from '../energyUsage.interface';
import { MyZappiSession } from '../session-expiry.interceptor';
import { EnergyUsagePanelComponent } from './energy-usage-panel.component';

describe('EnergyUsagePanelComponent', () => {
  const usageUrl = 'https://api.myzappiunofficial.com/energy-usage';
  const costUrl = 'https://api.myzappiunofficial.com/energy-cost';
  let fixture: ComponentFixture<EnergyUsagePanelComponent>;
  let component: EnergyUsagePanelComponent;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [EnergyUsagePanelComponent, EnergyCostPanelComponent],
      imports: [CommonModule, ...COMMON_TESTING_IMPORTS]
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(EnergyUsagePanelComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('bearerToken', 'Bearer test');
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('loads minute readings and an estimate for the same local day', async () => {
    const chartModule = await import('chart.js');
    const usage = expectDailyRequest(usageUrl, component.todayDate);
    const cost = expectDailyRequest(costUrl, component.todayDate);
    expect(usage.request.params.get('resolution')).toBe('minute');
    const page = fixture.nativeElement as HTMLElement;
    page.style.width = '320px';
    fixture.detectChanges();
    const grid = getComputedStyle(page.querySelector('.daily-grid')!);
    expect(grid.gridTemplateAreas).toBe('"cost" "history"');
    expect(grid.gridTemplateColumns.split(' ').length).toBe(1);
    expect(page.querySelector<HTMLButtonElement>('[aria-label="Next day"]')?.disabled).toBeTrue();
    expect(page.textContent).toContain('Loading energy readings');
    cost.flush({ currency: 'EUR', importCost: 2.36, exportCost: 1.28, totalCost: 1.08 });
    flushUsage(usage, true, { importedKW: 7.2, exportedKW: .04, consumedKW: .2, exportedKWh: .04, consumedKWh: .2 });
    await waitForChart();

    expect(page.textContent).toContain('€1.08');
    expect(page.textContent).toContain('Estimated net cost so far');
    const totals = Array.from(page.querySelectorAll('.series-total'), total => total.textContent?.trim());
    expect(totals).toEqual(['0.5 kWh', '0.04 kWh', '0.2 kWh']);
    expect(page.querySelector('figcaption')?.textContent).toContain('Gaps show missing readings');
    expect(component.usageState).toBe('ready');
    expect(component.chartRendered).toBeTrue();
    expect(page.querySelectorAll('canvas').length).toBe(1);
    const chart = chartModule.Chart.getChart(page.querySelector('canvas')!) as Chart<'line'>;
    expect(chart.data.datasets.map(dataset => dataset.label))
      .toEqual(['Grid import', 'Grid export', 'Solar used on site']);
    expect(chart.data.datasets.map(dataset => dataset.borderDash ?? [])).toEqual([[], [], []]);
    expect(new Set(chart.data.datasets.map(dataset => dataset.borderColor)).size).toBe(3);
    expect(chart.data.datasets.map(dataset => dataset.fill)).toEqual(['origin', 'origin', 'origin']);
    const fills = chart.data.datasets.map(dataset => String(dataset.backgroundColor).toLowerCase());
    expect(new Set(fills).size).toBe(3);
    fills.forEach((fill, index) => {
      expect(fill).toMatch(/^#[0-9a-f]{6}$/);
      expect(fill).not.toBe(String(chart.data.datasets[index].borderColor).toLowerCase());
    });
    expect(chart.options.plugins?.filler?.drawTime).toBe('beforeDatasetsDraw');
    expect(chart.data.datasets.map((_, index) => chart.getDatasetMeta(index).yScale?.id))
      .toEqual(['y', 'y', 'y']);
    expect(chart.scales['y'].min).toBeLessThan(0);
    expect(chart.scales['y'].max).toBeGreaterThanOrEqual(7.2);
    const exportValues = chart.data.datasets[1].data;
    expect(exportValues).toContain(0);
    const isolatedMinute = exportValues.indexOf(-.04);
    expect(isolatedMinute).toBeGreaterThan(-1);
    expect(exportValues[isolatedMinute - 1]).toBeNull();
    expect(exportValues[isolatedMinute + 1]).toBeNull();
    expect(chart.data.datasets[1].spanGaps).toBeFalse();
    expect(chart.getDatasetMeta(1).data[isolatedMinute].options['radius']).toBeGreaterThan(0);
  });

  it('toggles an individual legend series without changing totals or making requests', async () => {
    const chartModule = await import('chart.js');
    flushUsage(expectDailyRequest(usageUrl, component.todayDate), true);
    expectDailyRequest(costUrl, component.todayDate)
      .flush({ currency: 'EUR', importCost: 2.36, exportCost: 1.28, totalCost: 1.08 });
    await waitForChart();

    const page = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(page.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'));
    expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
    const exportButton = buttons.find(button => button.textContent?.includes('Grid export'))!;
    const chart = chartModule.Chart.getChart(page.querySelector('canvas')!)!;
    expect(chart.isDatasetVisible(1)).toBeTrue();

    exportButton.click();
    fixture.detectChanges();

    expect(exportButton.getAttribute('aria-pressed')).toBe('false');
    expect(chart.isDatasetVisible(1)).toBeFalse();
    expect(chart.isDatasetVisible(0)).toBeTrue();
    expect(chart.isDatasetVisible(2)).toBeTrue();
    expect(Array.from(page.querySelectorAll('.series-total'), total => total.textContent?.trim()))
      .toEqual(['0.5 kWh', '1.0 kWh', '1.5 kWh']);
    expect(page.textContent).toContain('€1.08');

    exportButton.click();
    fixture.detectChanges();

    expect(exportButton.getAttribute('aria-pressed')).toBe('true');
    expect(chart.isDatasetVisible(1)).toBeTrue();
    expect(chartModule.Chart.getChart(page.querySelector('canvas')!)).toBe(chart);
    http.expectNone(request => request.url === usageUrl || request.url === costUrl);
  });

  it('keeps the displayed chart and cost when changing dates is paused', async () => {
    const session = TestBed.inject(MyZappiSession);
    const selected = component.selectedDate;
    flushUsage(expectDailyRequest(usageUrl, selected), true);
    expectDailyRequest(costUrl, selected).flush({ currency: 'EUR', importCost: 2.36, exportCost: 1.28, totalCost: 1.08 });
    await waitForChart();

    session.pause();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const previousDay = page.querySelector<HTMLButtonElement>('[aria-label="Previous day"]')!;
    expect(previousDay.disabled).toBeTrue();
    expect(page.querySelector<HTMLInputElement>('input[type="date"]')?.disabled).toBeTrue();
    expect(page.textContent).toContain('Daily energy updates are paused.');

    component.moveDay(-1);
    expect(component.selectedDate).toBe(selected);
    expect(component.chartRendered).toBeTrue();
    expect(page.textContent).toContain('€1.08');
    http.expectNone(request => [usageUrl, costUrl].includes(request.url));

    session.activate('Bearer renewed');
    fixture.detectChanges();
    expect(previousDay.disabled).toBeFalse();
  });

  it('cancels both resources on a date change and labels past cost as a credit', () => {
    const previousUsage = expectDailyRequest(usageUrl, component.todayDate);
    const previousCost = expectDailyRequest(costUrl, component.todayDate);
    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('[aria-label="Previous day"]')?.click();
    fixture.detectChanges();

    expect(component.selectedDate).not.toBe(component.todayDate);
    expect(previousUsage.cancelled).toBeTrue();
    expect(previousCost.cancelled).toBeTrue();
    expect(page.querySelector<HTMLButtonElement>('[aria-label="Next day"]')?.disabled).toBeFalse();
    expectDailyRequest(costUrl, component.selectedDate)
      .flush({ currency: 'GBP', importCost: 2, exportCost: 2.42, totalCost: -.42 });
    expectDailyRequest(usageUrl, component.selectedDate)
      .flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(page.textContent).toContain('£0.42');
    expect(page.textContent).toContain('Estimated net credit');
    expect(page.textContent).not.toContain('Estimated net credit so far');
    expect(page.textContent).toContain('Retry energy readings');
  });

  it('refreshes only the selected-day cost after a tariff save', () => {
    flushUsage(expectDailyRequest(usageUrl, component.todayDate));
    expectDailyRequest(costUrl, component.todayDate).flush(null, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    const setupLink = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('app-energy-cost-panel a');
    expect(setupLink?.hash).toBe('#dashboard-settings');

    fixture.componentRef.setInput('tariffRevision', 1);
    fixture.detectChanges();
    http.expectNone(request => request.url === usageUrl);
    expectDailyRequest(costUrl, component.todayDate)
      .flush({ currency: 'EUR', importCost: 0, exportCost: 0, totalCost: 0 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No energy readings');
    expect(fixture.nativeElement.textContent).toContain('Cost is unavailable');
    expect(fixture.nativeElement.textContent).not.toContain('€0.00');
  });

  it('offers a cost retry while keeping received readings', () => {
    const usage = expectDailyRequest(usageUrl, component.todayDate);
    flushUsage(usage, true);
    expectDailyRequest(costUrl, component.todayDate).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('.series-total')?.textContent).toContain('0.5 kWh');
    const retry = page.querySelector<HTMLButtonElement>('app-energy-cost-panel button');
    expect(retry?.textContent).toContain('Retry cost estimate');
    retry?.click();
    http.expectNone(request => request.url === usageUrl);
    expectDailyRequest(costUrl, component.todayDate)
      .flush({ currency: 'GBP', importCost: .5, exportCost: .5, totalCost: 0 });
    fixture.detectChanges();
    expect(page.textContent).toContain('£0.00');
    expect(page.textContent).toContain('Estimated net balance so far');
  });

  async function waitForChart(): Promise<void> {
    // The lazy Chart.js import can take more than one frame after the HTTP response.
    const deadline = performance.now() + 1000;
    while (!component.chartRendered && component.usageState === 'ready' && performance.now() < deadline) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    if (!component.chartRendered) {
      throw new Error(`Chart did not render (usage state: ${component.usageState})`);
    }
    fixture.detectChanges();
  }

  function expectDailyRequest(url: string, date: string): TestRequest {
    const request = http.expectOne(candidate => candidate.url === url);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('date')).toBe(date);
    expect(request.request.params.get('zoneId')).toBe(component.zoneId);
    expect(request.request.headers.get('Authorization')).toBe('Bearer test');
    return request;
  }

  function flushUsage(request: TestRequest, hasReadings = false, overrides: Partial<EnergyUsageReading> = {}): void {
    const date = request.request.params.get('date')!;
    const [year, month, day] = date.split('-').map(Number);
    const readings = hasReadings ? [{
      timestamp: new Date(year, month - 1, day, 12).toISOString(),
      solarGenerationKWh: 2.5,
      importedKWh: .5,
      exportedKWh: 1,
      consumedKWh: 1.5,
      importedKW: .5,
      exportedKW: 1,
      consumedKW: 1.5,
      ...overrides
    }, {
      timestamp: new Date(year, month - 1, day, 12, 2).toISOString(),
      solarGenerationKWh: 0,
      importedKWh: 0,
      exportedKWh: 0,
      consumedKWh: 0,
      importedKW: 0,
      exportedKW: 0,
      consumedKW: 0
    }] : [];
    request.flush({ date, zoneId: component.zoneId, resolution: 'minute', readings });
  }
});
