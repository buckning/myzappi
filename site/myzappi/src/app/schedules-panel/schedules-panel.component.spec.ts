import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { SchedulesPanelComponent } from './schedules-panel.component';
import { SchedulerService } from '../scheduler.service';
import { Schedule } from '../schedule.interface';

describe('SchedulesPanelComponent', () => {
  let component: SchedulesPanelComponent;
  let fixture: ComponentFixture<SchedulesPanelComponent>;
  let http: HttpTestingController;
  const url = 'https://api.myzappiunofficial.com/schedules';
  const schedule: Schedule = {
    id: 'schedule-a', zoneId: 'Europe/Dublin', recurrence: { timeOfDay: '07:00', daysOfWeek: [2] },
    action: { type: 'setEddiBoostFor', value: 'PT30M;tank=2', target: '30000001' }
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [SchedulesPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(SchedulesPanelComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    component.hubDetails = [
      { serialNumber: '30000001', deviceClass: 'EDDI', tank1Name: 'Tank 1', tank2Name: 'Hot water tank' },
      { serialNumber: '30000002', deviceClass: 'EDDI', tank1Name: 'Tank 1', tank2Name: 'Office tank' }
    ];
    fixture.detectChanges();
    http.expectOne(url).flush({ schedules: [schedule] });
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('displays the scheduled device tank and defaults older schedules to active', () => {
    expect(fixture.nativeElement.textContent).toContain('Hot water tank');
    expect(fixture.nativeElement.textContent).not.toContain('Office tank');
    expect(fixture.nativeElement.querySelector('input[type="checkbox"]').checked).toBeTrue();
  });

  it('applies a status change only after it is saved and allows retry after failure', () => {
    const row = component.schedules[0];
    component.toggleScheduleActive(row, false);
    component.toggleScheduleActive(row, false);
    const request = http.expectOne(`${url}/${schedule.id}`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ active: false });
    request.flush(null, { status: 503, statusText: 'Unavailable' });
    expect(row.active).toBeTrue();
    expect(component.errorMessage).toContain('Could not change');

    component.toggleScheduleActive(row, false);
    http.expectOne(`${url}/${schedule.id}`).flush(null);
    expect(row.active).toBeFalse();
  });

  it('reloads once on an inline save and unsubscribes on destroy', () => {
    const scheduler = TestBed.inject(SchedulerService);
    component.creating = true;
    scheduler.reloadSchedulePanel('');
    http.expectOne(url).flush({ schedules: [schedule] });
    expect(component.creating).toBeTrue();

    fixture.destroy();
    scheduler.reloadSchedulePanel('');
    http.expectNone(url);
  });
});
