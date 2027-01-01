import { ChangeDetectionStrategy, Component, DestroyRef, Injector, Input, OnInit, afterNextRender, inject } from '@angular/core';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { MatDialog } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin } from 'rxjs';
import { Automation, AutomationAction, AutomationOptions, AutomationPredicate } from '../automation.interface';
import { AutomationService } from '../automation.service';
import { Device } from '../device.interface';
import { AutomationDialogComponent, AutomationDialogData } from '../automation-dialog/automation-dialog.component';
import {
  actionLabel,
  automationUnitLabel,
  automationValueLabel,
  deviceClassLabel,
  operatorLabel,
  predicateLabel
} from '../automation-labels';

@Component({
  selector: 'app-automations-panel',
  templateUrl: './automations-panel.component.html',
  styleUrls: ['./automations-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class AutomationsPanelComponent implements OnInit {
  @Input() bearerToken = '';
  @Input() hubDetails: Device[] = [];

  loaded = false;
  loading = false;
  loadFailed = false;
  updating = false;
  creating = false;
  automations: Automation[] = [];
  errorMessage = '';
  statusMessage = '';

  private options?: AutomationOptions;
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  constructor(private readonly automationService: AutomationService, private readonly dialog: MatDialog) {}

  ngOnInit(): void { this.load(); }

  get canCreate(): boolean {
    return !!this.options && this.canUpdate && this.hubDetails.length > 0 && this.automations.length < 10;
  }

  get canUpdate(): boolean {
    return !this.loading && !this.loadFailed && !this.updating && !this.creating;
  }

  load(): void {
    if (this.loading || this.updating) {
      return;
    }
    this.loading = true;
    this.loadFailed = false;
    this.errorMessage = '';
    forkJoin({
      options: this.automationService.getOptions(this.bearerToken),
      automations: this.automationService.list(this.bearerToken)
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.options = result.options;
        this.automations = [...result.automations.automations].sort((first, second) => first.priority - second.priority);
        this.loaded = true;
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.loadFailed = true;
        this.errorMessage = 'Could not load your automations.';
      }
    });
  }

  openCreateDialog(): void {
    if (!this.options || !this.canCreate) {
      return;
    }
    this.creating = true;
    this.errorMessage = '';
    this.statusMessage = '';
    this.dialog.open<AutomationDialogComponent, AutomationDialogData, boolean>(AutomationDialogComponent, {
      width: '90%',
      maxWidth: '760px',
      disableClose: true,
      autoFocus: 'first-heading',
      ariaLabelledBy: 'automation-dialog-title',
      data: { bearerToken: this.bearerToken, hubDetails: this.hubDetails, options: this.options }
    }).afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(saved => {
      this.creating = false;
      if (saved) {
        this.statusMessage = 'Automation created.';
        this.load();
      }
    });
  }

  toggleActive(automation: Automation): void {
    if (!this.canUpdate) {
      return;
    }
    const active = !automation.active;
    this.update(
      this.automationService.setActive(this.bearerToken, automation.automationId, active),
      () => { automation.active = active; },
      active ? 'Automation enabled.' : 'Automation paused.',
      'Could not change the automation status. Try again.'
    );
  }

  deleteAutomation(automation: Automation): void {
    if (!this.canUpdate) {
      return;
    }
    this.update(
      this.automationService.delete(this.bearerToken, automation.automationId),
      () => {
        this.automations = this.withPriorities(this.automations.filter(current => current.automationId !== automation.automationId));
      },
      'Automation deleted.',
      'Could not delete the automation. Try again.'
    );
  }

  drop(event: CdkDragDrop<Automation[]>): void {
    this.reorder(event.previousIndex, event.currentIndex);
  }

  move(automation: Automation, direction: -1 | 1, control: HTMLButtonElement): void {
    const index = this.automations.indexOf(automation);
    this.reorder(index, index + direction, control);
  }

  whenLabel(predicate: AutomationPredicate): string {
    const target = predicate.target ? ` ${this.deviceLabel(predicate.target)}` : '';
    return `${predicateLabel(predicate.type)}${target} ${operatorLabel(predicate.operator).toLowerCase()} ${this.valueWithUnit(
      predicate.value, automationUnitLabel(predicate.type)
    )}`;
  }

  thenLabel(action: AutomationAction): string {
    const value = this.valueWithUnit(automationValueLabel(action.value), automationUnitLabel(action.type));
    return `${actionLabel(action.type)} · ${this.deviceLabel(action.target)} · ${value}`;
  }

  private reorder(previous: number, next: number, control?: HTMLButtonElement): void {
    if (!this.canUpdate || previous === next || previous < 0 || next < 0
      || previous >= this.automations.length || next >= this.automations.length) {
      return;
    }
    const ordered = [...this.automations];
    moveItemInArray(ordered, previous, next);
    this.update(
      this.automationService.reorder(this.bearerToken, ordered.map(automation => automation.automationId)),
      () => {
        const hadFocus = control?.ownerDocument.activeElement === control;
        this.automations = this.withPriorities(ordered);
        // A browser can drop focus when the focused row moves, even when Angular reuses its DOM.
        if (control && hadFocus) {
          afterNextRender({ write: () => {
            if (control.ownerDocument.activeElement === control.ownerDocument.body) {
              control.focus({ preventScroll: true });
            }
          } }, { injector: this.injector });
        }
      },
      `Automation moved to position ${next + 1}.`,
      'Could not change the automation order. Try again.'
    );
  }

  private update(request: Observable<unknown>, apply: () => void, success: string, error: string): void {
    this.updating = true;
    this.errorMessage = '';
    this.statusMessage = '';
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        apply();
        this.updating = false;
        this.statusMessage = success;
      },
      error: () => {
        this.updating = false;
        this.errorMessage = error;
      }
    });
  }

  private withPriorities(automations: Automation[]): Automation[] {
    return automations.map((automation, index) => ({ ...automation, priority: index + 1 }));
  }

  private deviceLabel(serialNumber: string): string {
    const device = this.hubDetails.find(current => current.serialNumber === serialNumber);
    return device ? `${deviceClassLabel(device.deviceClass)} ${serialNumber}` : serialNumber;
  }

  private valueWithUnit(value: string, unit: string): string {
    return unit === '%' ? `${value}%` : [value, unit].filter(Boolean).join(' ');
  }
}
