import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { EddiPanelComponent } from './eddi-panel.component';

describe('EddiPanelComponent', () => {
  let component: EddiPanelComponent;
  let fixture: ComponentFixture<EddiPanelComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [EddiPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(EddiPanelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('retains the last Eddi readings after a failed refresh and stops requesting when removed', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const statusUrl = 'https://api.myzappiunofficial.com/devices/30000001/status';
    fixture.componentRef.setInput('serialNumber', '30000001');
    fixture.componentRef.setInput('bearerToken', 'Bearer example');
    fixture.detectChanges();
    http.expectOne(statusUrl).flush({
      diversionAmountKW: 0.3, state: 'DIVERTING', activeHeater: 'Hot water tank', consumedThisSessionKWh: '2.4'
    });
    tick(15_000);
    http.expectOne(statusUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expect(component.reading.state).toBe('stale');
    expect(fixture.nativeElement.textContent).toContain('Hot water tank');
    expect(fixture.nativeElement.textContent).toContain('Showing the last available status');
    fixture.destroy();
    tick(30_000);
    http.verify();
  }));
});
