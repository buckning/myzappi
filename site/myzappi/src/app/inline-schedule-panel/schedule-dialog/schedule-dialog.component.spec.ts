import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { COMMON_TESTING_IMPORTS } from '../../testing/common-testing.module';
import { SchedulerService } from '../../scheduler.service';
import { ScheduleActionComponent } from '../../schedule-action.interface';
import { ScheduleDialogComponent } from './schedule-dialog.component';

@Component({ selector: 'app-test-schedule-action', template: '', standalone: false })
class TestScheduleActionComponent implements ScheduleActionComponent {
  actionTypeName = 'Set charge mode';
  getScheduleAction() { return { type: 'setChargeMode', value: 'ECO_PLUS' }; }
  scheduleConfigurationStarted() {}
  scheduleConfigurationCancelled() {}
  scheduleConfigurationComplete() {}
}

describe('ScheduleDialogComponent', () => {
  const url = 'https://api.myzappiunofficial.com/schedules';
  let fixture: ComponentFixture<ScheduleDialogComponent>;
  let http: HttpTestingController;
  let dialog: jasmine.SpyObj<MatDialogRef<ScheduleDialogComponent, boolean>>;

  beforeEach(() => {
    dialog = jasmine.createSpyObj('MatDialogRef', ['close']);
    TestBed.configureTestingModule({
      declarations: [ScheduleDialogComponent, TestScheduleActionComponent],
      imports: COMMON_TESTING_IMPORTS,
      providers: [
        { provide: MatDialogRef, useValue: dialog },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { actionComponentType: TestScheduleActionComponent, serialNumber: '10000001', deviceName: 'Zappi', bearerToken: 'Bearer token' }
        }
      ]
    });
    fixture = TestBed.createComponent(ScheduleDialogComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('keeps the device-scoped draft on error and reloads the list once after a successful retry', () => {
    const component = fixture.componentInstance;
    const reload = spyOn(TestBed.inject(SchedulerService), 'reloadSchedulePanel');
    component.recurringTime = '04:00';
    component.toggleDay(2);
    const complete = spyOn(component.actionComponent, 'scheduleConfigurationComplete');

    component.createSchedule();
    component.createSchedule();
    const request = http.expectOne(url);
    expect(request.request.body).toEqual({
      zoneId: component.zoneId,
      recurrence: { timeOfDay: '04:00', daysOfWeek: [2] },
      action: { type: 'setChargeMode', value: 'ECO_PLUS', target: '10000001' }
    });
    request.flush(null, { status: 503, statusText: 'Unavailable' });
    expect(dialog.close).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(component.errorMessage).toContain('Could not save');

    component.createSchedule();
    const retry = http.expectOne(url);
    expect(retry.request.body).toEqual(request.request.body);
    retry.flush(null);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledOnceWith('');
    expect(dialog.close).toHaveBeenCalledOnceWith(true);
  });
});
