import { ChangeDetectionStrategy, Component, DestroyRef, Inject, OnInit, Type, ViewChild, ViewContainerRef, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { ScheduleActionComponent } from '../../schedule-action.interface';
import { Schedule } from '../../schedule.interface';
import { SchedulerService } from '../../scheduler.service';

export interface ScheduleDialogData {
  actionComponentType: Type<ScheduleActionComponent>;
  serialNumber: string;
  bearerToken: string;
  deviceName: string;
}

@Component({
  selector: 'app-schedule-dialog',
  templateUrl: './schedule-dialog.component.html',
  styleUrls: ['./schedule-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class ScheduleDialogComponent implements OnInit {
  @ViewChild('actionContainer', { read: ViewContainerRef, static: true }) actionContainer!: ViewContainerRef;

  readonly daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  readonly weekdays = [2, 3, 4, 5, 6, 7, 1];
  readonly selectedDays = new Set<number>();
  readonly zoneId = Intl.DateTimeFormat().resolvedOptions().timeZone;
  readonly deviceName: string;
  startDateTime = '';
  recurringTime = '';
  actionType = '';
  selectedScheduleOption: 'one-time' | 'recurring' = 'recurring';
  actionComponent!: ScheduleActionComponent;
  isSubmitting = false;
  errorMessage = '';

  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private readonly dialogRef: MatDialogRef<ScheduleDialogComponent, boolean>,
    @Inject(MAT_DIALOG_DATA) private readonly data: ScheduleDialogData,
    private readonly http: HttpClient,
    private readonly schedulerService: SchedulerService
  ) {
    this.deviceName = data.deviceName || `Device ${data.serialNumber}`;
  }

  ngOnInit(): void {
    this.actionComponent = this.actionContainer.createComponent(this.data.actionComponentType).instance;
    this.actionType = this.actionComponent.actionTypeName;
    this.actionComponent.scheduleConfigurationStarted();
  }

  cancel(): void {
    if (!this.isSubmitting) {
      this.actionComponent.scheduleConfigurationCancelled();
      this.dialogRef.close();
    }
  }

  createSchedule(): void {
    if (this.isSubmitting || !this.isScheduleValid()) {
      return;
    }
    this.isSubmitting = true;
    this.errorMessage = '';
    this.http.post('https://api.myzappiunofficial.com/schedules', this.getRequestBody(), {
      headers: { 'Content-Type': 'application/json', Authorization: this.data.bearerToken },
      withCredentials: true
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.actionComponent.scheduleConfigurationComplete();
        this.schedulerService.reloadSchedulePanel('');
        this.dialogRef.close(true);
      },
      error: response => {
        this.isSubmitting = false;
        this.errorMessage = response.status === 400
          ? 'Check the schedule timing and action, then try again.'
          : 'Could not save the schedule. Try again.';
      }
    });
  }

  getRequestBody(): Schedule {
    const action = { ...this.actionComponent.getScheduleAction(), target: this.data.serialNumber };
    return this.selectedScheduleOption === 'recurring'
      ? {
        zoneId: this.zoneId,
        recurrence: { timeOfDay: this.recurringTime, daysOfWeek: [...this.selectedDays].sort((first, second) => first - second) },
        action
      }
      : { zoneId: this.zoneId, startDateTime: this.startDateTime, action };
  }

  isScheduleValid(): boolean {
    return !!this.actionComponent && (this.selectedScheduleOption === 'recurring'
      ? !!this.recurringTime && this.selectedDays.size > 0
      : new Date(this.startDateTime).getTime() > Date.now());
  }

  toggleDay(day: number): void {
    if (!this.selectedDays.delete(day)) {
      this.selectedDays.add(day);
    }
  }
}
