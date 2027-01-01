import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, Input, OnInit, ViewChild, afterNextRender, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription } from 'rxjs';
import { deviceClassLabel } from '../automation-labels';
import { Device } from '../device.interface';
import { Schedule, Schedules } from '../schedule.interface';
import { SchedulerService } from '../scheduler.service';

const ACTIONS: Record<string, { label: string; deviceClass: string }> = {
  setBoostKwh: { label: 'Boost to energy target', deviceClass: 'ZAPPI' },
  setBoostFor: { label: 'Boost for a duration', deviceClass: 'ZAPPI' },
  setBoostUntil: { label: 'Boost until a set time', deviceClass: 'ZAPPI' },
  setSmartBoost: { label: 'Smart boost', deviceClass: 'ZAPPI' },
  stopBoost: { label: 'Stop boost', deviceClass: 'ZAPPI' },
  setZappiMgl: { label: 'Set minimum green level', deviceClass: 'ZAPPI' },
  setChargeMode: { label: 'Set charge mode', deviceClass: 'ZAPPI' },
  unlockZappi: { label: 'Unlock Zappi', deviceClass: 'ZAPPI' },
  setEddiMode: { label: 'Set Eddi mode', deviceClass: 'EDDI' },
  setEddiBoostFor: { label: 'Boost Eddi', deviceClass: 'EDDI' },
  setLibbiEnabled: { label: 'Enable Libbi', deviceClass: 'LIBBI' },
  setLibbiChargeFromGrid: { label: 'Set charge from grid', deviceClass: 'LIBBI' },
  setLibbiChargeTarget: { label: 'Set charge target', deviceClass: 'LIBBI' }
};

const ACTION_VALUES: Record<string, string> = {
  ECO_PLUS: 'Eco+', ECO: 'Eco', FAST: 'Fast', STOP: 'Stop',
  STOPPED: 'Stopped', NORMAL: 'Normal', true: 'On', false: 'Off'
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SCHEDULES_URL = 'https://api.myzappiunofficial.com/schedules';

@Component({
  selector: 'app-schedules-panel',
  templateUrl: './schedules-panel.component.html',
  styleUrls: ['./schedules-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class SchedulesPanelComponent implements OnInit {
  @Input() bearerToken = '';
  @Input() hubDetails: Device[] = [];
  @ViewChild('newSchedule') private newSchedule?: ElementRef<HTMLButtonElement>;

  creating = false;
  loading = true;
  loadFailed = false;
  pending = false;
  deviceFilter = '';
  schedules: Schedule[] = [];
  errorMessage = '';
  statusMessage = '';

  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readRequest?: Subscription;
  private reloadPending = false;

  constructor(private readonly http: HttpClient, private readonly schedulerService: SchedulerService) {}

  ngOnInit(): void {
    this.readSchedules();
    this.schedulerService.reloadSchedulePanelEvent$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.statusMessage = 'Schedule created.';
      this.readSchedules();
    });
  }

  get deviceClasses(): string[] {
    return [...new Set(this.hubDetails.map(device => device.deviceClass))];
  }

  get filteredSchedules(): Schedule[] {
    return this.deviceFilter && this.deviceClasses.includes(this.deviceFilter)
      ? this.schedules.filter(schedule => this.deviceClass(schedule) === this.deviceFilter)
      : this.schedules;
  }

  get canCreate(): boolean {
    return !this.loading && !this.pending && !this.loadFailed && this.schedules.length <= 20 && this.hubDetails.length > 0;
  }

  beginCreating(): void {
    if (this.canCreate) {
      this.creating = true;
    }
  }

  finishCreating(saved: boolean): void {
    this.creating = false;
    afterNextRender({ write: () => this.newSchedule?.nativeElement.focus({ preventScroll: true }) }, { injector: this.injector });
    if (saved) {
      this.statusMessage = 'Schedule created.';
      this.readSchedules();
    }
  }

  classLabel(deviceClass: string): string {
    return deviceClassLabel(deviceClass);
  }

  deviceLabel(schedule: Schedule): string {
    const deviceClass = this.deviceClass(schedule);
    const target = schedule.action.target;
    return `${deviceClass ? this.classLabel(deviceClass) : 'Device'} ${target}`.trim();
  }

  actionLabel(schedule: Schedule): string {
    return ACTIONS[schedule.action.type]?.label ?? schedule.action.type;
  }

  actionValue(schedule: Schedule): string {
    const { type, value } = schedule.action;
    switch (type) {
      case 'setBoostKwh':
        return `${value} kWh`;
      case 'setSmartBoost': {
        const [energy, finishTime] = value.split(';');
        return finishTime ? `${energy} kWh · Finish by ${finishTime}` : `${energy} kWh`;
      }
      case 'setEddiBoostFor':
      case 'setBoostFor': {
        const [duration, tank] = value.split(';');
        const [, hours, minutes] = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(duration) ?? [];
        const formatted = [hours && `${hours} hr`, minutes && `${minutes} min`].filter(Boolean).join(' ');
        return [formatted || duration, this.tankLabel(schedule.action.target, tank)].filter(Boolean).join(' · ');
      }
      case 'setZappiMgl':
      case 'setLibbiChargeTarget':
        return `${value}%`;
      default:
        return ACTION_VALUES[value] ?? value;
    }
  }

  repeatLabel(schedule: Schedule): string {
    const days = [...new Set(schedule.recurrence?.daysOfWeek ?? [])].map(day => DAYS[day - 1]).filter(Boolean);
    return days.length === 7 ? 'Every day' : days.join(', ');
  }

  readSchedules(): void {
    if (this.pending) {
      this.reloadPending = true;
      return;
    }
    this.readRequest?.unsubscribe();
    this.loading = true;
    this.loadFailed = false;
    this.errorMessage = '';
    this.readRequest = this.http.get<Schedules>(SCHEDULES_URL, this.requestOptions)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: data => {
          this.schedules = data.schedules.map(schedule => ({ ...schedule, active: schedule.active !== false }));
          this.loading = false;
        },
        error: () => {
          this.loading = false;
          this.loadFailed = true;
          this.errorMessage = 'Could not load your schedules.';
        }
      });
  }

  toggleScheduleActive(schedule: Schedule, active: boolean): void {
    if (this.loading || this.pending || !schedule.id || schedule.active === active) {
      return;
    }
    this.updateSchedule(
      this.http.patch(`${SCHEDULES_URL}/${schedule.id}`, { active }, this.requestOptions),
      () => { schedule.active = active; },
      active ? 'Schedule enabled.' : 'Schedule paused.',
      'Could not change the schedule status. Try again.'
    );
  }

  deleteSchedule(schedule: Schedule): void {
    if (this.loading || this.pending || !schedule.id) {
      return;
    }
    this.updateSchedule(
      this.http.delete(`${SCHEDULES_URL}/${schedule.id}`, this.requestOptions),
      () => { this.schedules = this.schedules.filter(row => row.id !== schedule.id); },
      'Schedule deleted.',
      'Could not delete the schedule. Try again.'
    );
  }

  private updateSchedule(request: Observable<unknown>, apply: () => void, success: string, error: string): void {
    this.pending = true;
    this.statusMessage = '';
    this.errorMessage = '';
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        apply();
        this.statusMessage = success;
        this.finishUpdate();
      },
      error: () => {
        this.finishUpdate();
        this.errorMessage = error;
      }
    });
  }

  private finishUpdate(): void {
    this.pending = false;
    if (this.reloadPending) {
      this.reloadPending = false;
      this.readSchedules();
    }
  }

  private deviceClass(schedule: Schedule): string | undefined {
    return this.hubDetails.find(device => device.serialNumber === schedule.action.target)?.deviceClass
      ?? ACTIONS[schedule.action.type]?.deviceClass;
  }

  private tankLabel(serialNumber: string, setting?: string): string {
    const tank = /^tank=([12])$/.exec(setting ?? '')?.[1];
    if (!tank) {
      return '';
    }
    const device = this.hubDetails.find(item => item.serialNumber === serialNumber && item.deviceClass === 'EDDI');
    return (tank === '1' ? device?.tank1Name : device?.tank2Name)?.trim() || `Tank ${tank}`;
  }

  private get requestOptions() {
    return {
      headers: { 'Content-Type': 'application/json', Authorization: this.bearerToken },
      withCredentials: true
    };
  }
}
