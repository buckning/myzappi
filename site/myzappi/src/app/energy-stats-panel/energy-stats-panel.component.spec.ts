import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { COMMON_TESTING_IMPORTS, COMMON_TESTING_SCHEMAS } from 'src/app/testing/common-testing.module';

import { MYZAPPI_API } from '../myzappi-api';
import { MyZappiSession } from '../session-expiry.interceptor';
import { EnergyStatsPanelComponent } from './energy-stats-panel.component';

describe('EnergyStatsPanelComponent', () => {
  let component: EnergyStatsPanelComponent;
  let fixture: ComponentFixture<EnergyStatsPanelComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [EnergyStatsPanelComponent],
      imports: COMMON_TESTING_IMPORTS,
      schemas: COMMON_TESTING_SCHEMAS
    });
    fixture = TestBed.createComponent(EnergyStatsPanelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the last measurements and time visible until a fresh reading arrives after sign-in', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const session = TestBed.inject(MyZappiSession);
    const url = `${MYZAPPI_API}/energy-summary`;
    const page = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('bearerToken', 'Bearer test-token');
    fixture.detectChanges();
    http.expectOne(url).flush({ solarGenerationKW: 4.8, consumingKW: 3.2, importingKW: 0, exportingKW: 1.6 });
    fixture.detectChanges();

    const timestamp = page.querySelector('.reading-time')?.textContent;
    expect(timestamp).toContain('Last read');
    session.pause();
    tick(60_000);
    fixture.detectChanges();
    http.expectNone(url);
    expect(page.querySelector('.overview-readings')?.textContent).toContain('4.8');
    expect(page.querySelector('.reading-time')?.textContent).toBe(timestamp);
    expect(page.querySelector('.reading-notice')?.textContent).toContain('Updates paused');

    session.activate('Bearer renewed-test-token');
    const freshReading = http.expectOne(url);
    fixture.detectChanges();
    expect(page.querySelector('.overview-readings')?.textContent).toContain('4.8');
    expect(page.querySelector('.reading-time')?.textContent).toBe(timestamp);
    freshReading.flush({ solarGenerationKW: 4.5, consumingKW: 3.4, importingKW: 0, exportingKW: 1.1 });
    fixture.detectChanges();

    expect(page.querySelector('.overview-readings')?.textContent).toContain('4.5');
    expect(page.querySelector('.reading-time')?.textContent).not.toBe(timestamp);
    expect(page.querySelector('.reading-notice')).toBeNull();
    fixture.destroy();
    http.verify();
  }));
});
