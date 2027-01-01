import { AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { deviceClassLabel } from '../automation-labels';
import { Device } from '../device.interface';
import { Schedule } from '../schedule.interface';

const ACTIONS = {
  ZAPPI: [
    { value: 'setBoostKwh', label: 'Boost until energy target is reached' },
    { value: 'setSmartBoost', label: 'Set smart boost' },
    { value: 'stopBoost', label: 'Stop boost' },
    { value: 'setChargeMode', label: 'Set charge mode' },
    { value: 'setZappiMgl', label: 'Set minimum green level' },
    { value: 'unlockZappi', label: 'Unlock Zappi' }
  ],
  EDDI: [
    { value: 'setEddiMode', label: 'Set Eddi mode' },
    { value: 'setEddiBoostFor', label: 'Boost Eddi' }
  ],
  LIBBI: [{ value: 'setLibbiEnabled', label: 'Enable or disable Libbi' }]
};

const LINKED_LIBBI_ACTIONS = [
  { value: 'setLibbiChargeTarget', label: 'Set charge target' },
  { value: 'setLibbiChargeFromGrid', label: 'Set charge from grid' }
];

@Component({
  selector: 'app-create-onetime-schedule-panel',
  templateUrl: './create-onetime-schedule-panel.component.html',
  styleUrls: ['./create-onetime-schedule-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class CreateOnetimeSchedulePanelComponent implements OnInit, AfterViewInit {
  @Input() bearerToken = '';
  @Input() hubDetails: Device[] = [];
  @Output() readonly viewListSchedulesScreen = new EventEmitter<boolean>();
  @ViewChild('heading') private heading!: ElementRef<HTMLHeadingElement>;

  readonly daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  readonly weekdays = [2, 3, 4, 5, 6, 7, 1];
  readonly zoneId = Intl.DateTimeFormat().resolvedOptions().timeZone;
  readonly selectedDays = new Set<number>();
  selectedScheduleOption: 'one-time' | 'recurring' = 'recurring';
  targetSerialNumber = '';
  scheduleType = '';
  scheduleActionValue: string | number | null = '';
  smartBoostTime = '00:00';
  scheduleTime = '';
  startDateTime = '';
  selectedTank = 1;
  saving = false;
  errorMessage = '';

  private linkedLibbi = false;
  private readonly destroyRef = inject(DestroyRef);

  constructor(private readonly http: HttpClient) {}

  ngOnInit(): void {
    const firstDevice = this.devices[0];
    if (firstDevice) {
      this.selectDevice(firstDevice.serialNumber);
    }
    if (this.devices.some(device => device.deviceClass === 'LIBBI')) {
      this.http.get<{ myaccountRegistered: boolean }>('https://api.myzappiunofficial.com/account/summary', this.requestOptions)
        .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: account => { this.linkedLibbi = account.myaccountRegistered; },
          error: () => { this.linkedLibbi = false; }
        });
    }
  }

  ngAfterViewInit(): void {
    this.heading.nativeElement.focus();
  }

  get devices(): Device[] {
    return this.hubDetails.filter(device => Object.hasOwn(ACTIONS, device.deviceClass));
  }

  get targetDevice(): Device | undefined {
    return this.devices.find(device => device.serialNumber === this.targetSerialNumber);
  }

  get options(): { value: string; label: string }[] {
    const deviceClass = this.targetDevice?.deviceClass as keyof typeof ACTIONS | undefined;
    if (!deviceClass) {
      return [];
    }
    return deviceClass === 'LIBBI' && this.linkedLibbi
      ? [...ACTIONS.LIBBI, ...LINKED_LIBBI_ACTIONS]
      : ACTIONS[deviceClass];
  }

  deviceLabel(device: Device): string {
    return `${deviceClassLabel(device.deviceClass)} ${device.serialNumber}`;
  }

  selectDevice(serialNumber: string): void {
    const previousClass = this.targetDevice?.deviceClass;
    this.targetSerialNumber = serialNumber;
    this.selectedTank = 1;
    if (previousClass !== this.targetDevice?.deviceClass) {
      this.selectAction(this.options[0]?.value ?? '');
    }
  }

  selectAction(action: string): void {
    this.scheduleType = action;
    this.scheduleActionValue = action === 'setChargeMode' ? 'ECO_PLUS' : '';
  }

  toggleDay(day: number): void {
    if (!this.selectedDays.delete(day)) {
      this.selectedDays.add(day);
    }
  }

  cancel(): void {
    if (!this.saving) {
      this.viewListSchedulesScreen.emit(false);
    }
  }

  saveSchedule(): void {
    if (this.saving || !this.isScheduleValid()) {
      return;
    }
    this.saving = true;
    this.errorMessage = '';
    this.http.post('https://api.myzappiunofficial.com/schedules', this.getRequestBody(), this.requestOptions)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => this.viewListSchedulesScreen.emit(true),
        error: response => {
          this.saving = false;
          this.errorMessage = response.status === 400
            ? 'Check the schedule timing and action, then try again.'
            : 'Could not save the schedule. Try again.';
        }
      });
  }

  getRequestBody(): Schedule {
    const action = { type: this.scheduleType, target: this.targetSerialNumber, value: this.actionValue() };
    return this.selectedScheduleOption === 'recurring'
      ? {
        zoneId: this.zoneId,
        recurrence: { timeOfDay: this.scheduleTime, daysOfWeek: [...this.selectedDays].sort((first, second) => first - second) },
        action
      }
      : { zoneId: this.zoneId, startDateTime: this.startDateTime, action };
  }

  isScheduleValid(): boolean {
    const validTime = this.selectedScheduleOption === 'recurring'
      ? !!this.scheduleTime && this.selectedDays.size > 0
      : new Date(this.startDateTime).getTime() > Date.now();
    return !!this.targetDevice && validTime && this.options.some(option => option.value === this.scheduleType)
      && this.isActionValid();
  }

  private actionValue(): string {
    const value = String(this.scheduleActionValue ?? '');
    if (this.scheduleType === 'setEddiBoostFor') {
      return `PT${value}M;tank=${this.selectedTank}`;
    }
    if (this.scheduleType === 'setSmartBoost') {
      return `${value};${this.smartBoostTime}`;
    }
    return value;
  }

  private isActionValid(): boolean {
    const value = this.scheduleActionValue;
    switch (this.scheduleType) {
      case 'stopBoost':
      case 'unlockZappi':
        return true;
      case 'setChargeMode':
        return ['ECO_PLUS', 'ECO', 'FAST', 'STOP'].includes(String(value));
      case 'setEddiMode':
        return ['NORMAL', 'STOPPED'].includes(String(value));
      case 'setLibbiEnabled':
      case 'setLibbiChargeFromGrid':
        return ['true', 'false'].includes(String(value));
      case 'setSmartBoost':
        return !!this.smartBoostTime && this.isWholeNumber(value, 1, 99);
      case 'setZappiMgl':
        return this.isWholeNumber(value, 1, 100);
      case 'setLibbiChargeTarget':
        return this.isWholeNumber(value, 0, 100);
      default:
        return this.isWholeNumber(value, 1, 99);
    }
  }

  private isWholeNumber(value: string | number | null, min: number, max: number): boolean {
    const number = Number(value);
    return value !== null && value !== '' && Number.isInteger(number) && number >= min && number <= max;
  }

  private get requestOptions() {
    return {
      headers: { 'Content-Type': 'application/json', Authorization: this.bearerToken },
      withCredentials: true
    };
  }
}
