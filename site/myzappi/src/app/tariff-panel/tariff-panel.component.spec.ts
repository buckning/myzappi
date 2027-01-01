import { CommonModule } from '@angular/common';
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { TariffPanelComponent } from './tariff-panel.component';

describe('TariffPanelComponent', () => {
  const tariffUrl = 'https://api.myzappiunofficial.com/tariff';
  const night = { name: 'Night', start: '21:30', end: '05:00', importCostPerKwh: .15, exportCostPerKwh: .21 };
  const day = { name: 'Day', start: '05:00', end: '21:30', importCostPerKwh: .32, exportCostPerKwh: .21 };
  let component: TariffPanelComponent;
  let fixture: ComponentFixture<TariffPanelComponent>;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [TariffPanelComponent],
      imports: [CommonModule, ...COMMON_TESTING_IMPORTS],
      schemas: COMMON_TESTING_SCHEMAS
    });
    httpTestingController = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TariffPanelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => httpTestingController.verify());

  it('shows a load failure with retry and treats a missing record as an empty setup', () => {
    const page = fixture.nativeElement as HTMLElement;
    httpTestingController.expectOne(tariffUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Could not load');
    expect(page.textContent).not.toContain('Set up tariffs');

    component.readTariffs();
    httpTestingController.expectOne(tariffUrl).flush(null, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.textContent).toContain('Set up tariffs');
  });

  it('shows saved rates without emitting a change and cancels draft edits', () => {
    const changed = spyOn(component.tariffChangeEvent, 'emit');
    httpTestingController.expectOne(tariffUrl).flush({ currency: 'EUR', tariffs: [night, day] });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.textContent).toContain('All day covered');
    expect(page.textContent).toContain('€0.15');
    expect(changed).not.toHaveBeenCalled();

    component.beginEdit();
    component.draft!.currency = 'GBP';
    component.draft!.tariffs[0].importCostPerKwh = .25;
    component.cancelEdit();

    expect(component.draft).toBeNull();
    expect(component.saved).toEqual({ currency: 'EUR', tariffs: [night, day] });
    httpTestingController.expectNone({ method: 'POST', url: tariffUrl });
  });

  it('keeps overlapping legacy windows visible and blocks saving gaps or overlaps', () => {
    const overlappingDay = { ...day, end: '22:00' };
    httpTestingController.expectOne(tariffUrl).flush({ currency: 'EUR', tariffs: [night, overlappingDay] });
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.textContent).toContain('Rate windows overlap');
    expect(page.querySelectorAll('.rate-list li').length).toBe(2);
    component.beginEdit();
    component.saveTariffs();
    httpTestingController.expectNone({ method: 'POST', url: tariffUrl });

    component.draft!.tariffs[1].end = '21:00';
    expect(component.checkCoverage(component.draft!.tariffs)).toBe('gap');
    component.saveTariffs();
    httpTestingController.expectNone({ method: 'POST', url: tariffUrl });
  });

  it('supports a legacy midnight end, preserves a failed save and emits only once after retry succeeds', () => {
    const allDay = { ...day, start: '00:00', end: '24:00', exportCostPerKwh: 0 };
    const changed = spyOn(component.tariffChangeEvent, 'emit');
    httpTestingController.expectOne(tariffUrl).flush({ currency: 'GBP', tariffs: [allDay] });
    component.beginEdit();
    component.saveTariffs();
    component.saveTariffs();

    const first = httpTestingController.expectOne({ method: 'POST', url: tariffUrl });
    expect(first.request.body).toEqual({ currency: 'GBP', tariffs: [{ ...allDay, end: '00:00' }] });
    first.flush(null, { status: 503, statusText: 'Unavailable' });

    expect(component.draft!.tariffs[0].exportCostPerKwh).toBe(0);
    expect(component.saveError).toContain('Your edits are still here');
    expect(changed).not.toHaveBeenCalled();

    component.saveTariffs();
    httpTestingController.expectOne({ method: 'POST', url: tariffUrl }).flush(null);

    expect(component.draft).toBeNull();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
