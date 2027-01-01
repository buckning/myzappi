import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { CreateOnetimeSchedulePanelComponent } from './create-onetime-schedule-panel.component';

describe('CreateOnetimeSchedulePanelComponent', () => {
  let component: CreateOnetimeSchedulePanelComponent;
  let fixture: ComponentFixture<CreateOnetimeSchedulePanelComponent>;
  let http: HttpTestingController;
  const url = 'https://api.myzappiunofficial.com/schedules';

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [CreateOnetimeSchedulePanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(CreateOnetimeSchedulePanelComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    component.bearerToken = 'Bearer token';
    component.hubDetails = [
      { serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' },
      { serialNumber: '30000001', deviceClass: 'EDDI', tank1Name: 'Hot water tank', tank2Name: 'Utility tank' },
      { serialNumber: '30000002', deviceClass: 'EDDI', tank1Name: 'Kitchen tank', tank2Name: 'Office tank' }
    ];
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('uses the target Eddi tank and preserves the recurring payload on retry', () => {
    const saved = spyOn(component.viewListSchedulesScreen, 'emit');
    component.selectDevice('30000002');
    component.selectAction('setEddiBoostFor');
    component.selectedTank = 2;
    component.scheduleActionValue = 30;
    component.scheduleTime = '07:30';
    component.toggleDay(1);
    component.toggleDay(3);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Office tank');
    expect(fixture.nativeElement.textContent).not.toContain('Utility tank');

    component.saveSchedule();
    component.saveSchedule();
    const request = http.expectOne(url);
    const payload = {
      zoneId: component.zoneId,
      recurrence: { timeOfDay: '07:30', daysOfWeek: [1, 3] },
      action: { type: 'setEddiBoostFor', target: '30000002', value: 'PT30M;tank=2' }
    };
    expect(request.request.body).toEqual(payload);
    request.flush(null, { status: 503, statusText: 'Unavailable' });
    expect(saved).not.toHaveBeenCalled();
    expect(component.errorMessage).toContain('Could not save');

    component.saveSchedule();
    const retry = http.expectOne(url);
    expect(retry.request.body).toEqual(payload);
    retry.flush(null);
    expect(saved).toHaveBeenCalledOnceWith(true);
  });

  it('preserves the local one-off time and smart boost finish time', () => {
    component.selectAction('setSmartBoost');
    component.scheduleActionValue = 8;
    component.smartBoostTime = '06:30';
    component.startDateTime = '2099-12-27T04:15';
    component.selectedScheduleOption = 'one-time';
    component.saveSchedule();

    const request = http.expectOne(url);
    expect(request.request.body).toEqual({
      zoneId: component.zoneId,
      startDateTime: '2099-12-27T04:15',
      action: { type: 'setSmartBoost', target: '10000001', value: '8;06:30' }
    });
    request.flush(null);
  });
});
