import { Component, Input, ChangeDetectionStrategy, Type } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ScheduleActionComponent } from '../schedule-action.interface';
import { ScheduleDialogComponent, ScheduleDialogData } from './schedule-dialog/schedule-dialog.component';

@Component({
    selector: 'app-inline-schedule-panel',
    templateUrl: './inline-schedule-panel.component.html',
    styleUrls: ['./inline-schedule-panel.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class InlineSchedulePanelComponent {
  @Input() actionComponentType?: Type<ScheduleActionComponent>;
  @Input() bearerToken = '';
  @Input() serialNumber = '';
  @Input() deviceName: string = '';

  constructor(private readonly dialog: MatDialog) {}

  openScheduleDialog(): void {
    if (!this.actionComponentType || !this.serialNumber) {
      return;
    }
    this.dialog.open<ScheduleDialogComponent, ScheduleDialogData>(ScheduleDialogComponent, {
      width: '90%',
      maxWidth: '450px',
      disableClose: true,
      autoFocus: 'first-heading',
      ariaLabelledBy: 'inline-schedule-title',
      data: {
        actionComponentType: this.actionComponentType,
        bearerToken: this.bearerToken,
        serialNumber: this.serialNumber,
        deviceName: this.deviceName
      }
    });
  }
}
