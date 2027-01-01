import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { of, Subject, throwError } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { AutomationsPanelComponent } from './automations-panel.component';
import { AutomationService } from '../automation.service';

describe('AutomationsPanelComponent', () => {
  let component: AutomationsPanelComponent;
  let fixture: ComponentFixture<AutomationsPanelComponent>;
  let automationService: jasmine.SpyObj<AutomationService>;
  let dialog: jasmine.SpyObj<MatDialog>;

  const options = {
    predicates: [{ type: 'ENERGY_EXPORTING_KW', valueType: 'DECIMAL', requiresTarget: false }],
    operators: ['GREATER_THAN', 'LESS_THAN'],
    actions: [{ type: 'setChargeMode', valueType: 'ENUM', deviceClass: 'ZAPPI', allowedValues: ['ECO_PLUS'] }]
  };
  const automation = {
    automationId: 'a',
    active: true,
    priority: 1,
    predicate: { type: 'ENERGY_EXPORTING_KW', operator: 'GREATER_THAN' as const, value: '2.0' },
    action: { type: 'setChargeMode', target: '10000001', value: 'ECO_PLUS' }
  };

  beforeEach(() => {
    automationService = jasmine.createSpyObj('AutomationService', ['getOptions', 'list', 'create', 'setActive', 'delete', 'reorder']);
    dialog = jasmine.createSpyObj('MatDialog', ['open']);
    automationService.getOptions.and.returnValue(of(options));
    automationService.list.and.returnValue(of({ automations: [automation] }));
    automationService.create.and.returnValue(of(automation));
    automationService.setActive.and.returnValue(of(undefined));
    automationService.delete.and.returnValue(of(undefined));
    automationService.reorder.and.returnValue(of(undefined));

    TestBed.configureTestingModule({
      declarations: [AutomationsPanelComponent],
      providers: [
        { provide: AutomationService, useValue: automationService },
        { provide: MatDialog, useValue: dialog }
      ],
      imports: [DragDropModule]
    });
    fixture = TestBed.createComponent(AutomationsPanelComponent);
    component = fixture.componentInstance;
    component.bearerToken = 'Bearer token';
    component.hubDetails = [{ serialNumber: '10000001', deviceClass: 'ZAPPI', tank1Name: '', tank2Name: '' }];
  });

  it('loads automations and options on init', () => {
    fixture.detectChanges();

    expect(component.loaded).toBeTrue();
    expect(component.automations.length).toBe(1);
    expect(automationService.getOptions).toHaveBeenCalledWith('Bearer token');
    expect(automationService.list).toHaveBeenCalledWith('Bearer token');
  });

  it('renders the beta title and plain-language feature description', () => {
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('(Beta)');
    expect(text).toContain('MyZappi checks your conditions about every five minutes.');
  });

  it('opens the create automation dialog', () => {
    dialog.open.and.returnValue({ afterClosed: () => of(null) } as any);
    fixture.detectChanges();

    component.openCreateDialog();

    expect(dialog.open).toHaveBeenCalledWith(jasmine.any(Function), jasmine.objectContaining({
      ariaLabelledBy: 'automation-dialog-title',
      disableClose: true
    }));
  });

  it('reloads the list after the dialog confirms a save', () => {
    dialog.open.and.returnValue({ afterClosed: () => of(true) } as any);
    fixture.detectChanges();

    component.openCreateDialog();

    expect(automationService.list).toHaveBeenCalledTimes(2);
    expect(automationService.create).not.toHaveBeenCalled();
  });

  it('shows an error when loading automations fails', () => {
    automationService.list.and.returnValue(throwError(() => ({ status: 503 })));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Could not load your automations.');
    expect(fixture.nativeElement.textContent).toContain('Retry');
  });

  it('toggles an automation active state', () => {
    fixture.detectChanges();

    component.toggleActive(component.automations[0]);

    expect(automationService.setActive).toHaveBeenCalledWith('Bearer token', 'a', false);
  });

  it('deletes an automation', () => {
    fixture.detectChanges();

    component.deleteAutomation(component.automations[0]);

    expect(automationService.delete).toHaveBeenCalledWith('Bearer token', 'a');
  });

  it('removes the final automation from the visible list after delete succeeds', () => {
    const deleteCompleted = new Subject<void>();
    automationService.delete.and.returnValue(deleteCompleted.asObservable());
    fixture.detectChanges();

    component.deleteAutomation(component.automations[0]);

    expect(component.automations.length).toBe(1);

    deleteCompleted.next();
    deleteCompleted.complete();
    fixture.detectChanges();

    expect(component.automations.length).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('You have no automations.');
  });

  it('sends normalized ordered ids after drag and drop', () => {
    automationService.list.and.returnValue(of({ automations: [automation, { ...automation, automationId: 'b', priority: 2 }] }));
    fixture.detectChanges();

    component.drop({ previousIndex: 1, currentIndex: 0 } as any);

    expect(automationService.reorder).toHaveBeenCalledWith('Bearer token', ['b', 'a']);
  });

  it('renders rule summaries in a priority list with the target device', () => {
    automationService.list.and.returnValue(of({ automations: [{ ...automation, name: 'Named automation' }] }));
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).not.toContain('Named automation');
    expect(text).toContain('When Exporting greater than 2.0 kW');
    expect(text).toContain('Then Set charge mode · Zappi 10000001 · Eco+');
  });

  it('renders percentage units in saved automation summaries', () => {
    automationService.list.and.returnValue(of({
      automations: [{
        ...automation,
        predicate: {
          type: 'LIBBI_STATE_OF_CHARGE_PERCENT',
          target: '20000001',
          operator: 'LESS_THAN' as const,
          value: '80'
        },
        action: { type: 'setZappiMgl', target: '10000001', value: '45' }
      }]
    }));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Libbi state of charge 20000001 less than 80%');
    expect(fixture.nativeElement.textContent).toContain('Set minimum green level · Zappi 10000001 · 45%');
  });

  it('does not add units to unitless saved automation actions', () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Set charge mode · Zappi 10000001 · Eco+');
    expect(fixture.nativeElement.textContent).not.toContain('Eco+ %');
  });

  it('does not render runtime state fields', () => {
    automationService.list.and.returnValue(of({ automations: [{ ...automation, lastTriggeredAt: '2026-05-30T12:00' } as any] }));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('lastTriggeredAt');
    expect(fixture.nativeElement.textContent).not.toContain('2026-05-30T12:00');
  });

  it('keeps the current order on failure and blocks moves while a request is pending', () => {
    automationService.list.and.returnValue(of({ automations: [automation, { ...automation, automationId: 'b', priority: 2 }] }));
    const request = new Subject<void>();
    automationService.reorder.and.returnValue(request);
    fixture.detectChanges();
    const moveDown = fixture.nativeElement.querySelectorAll('.order-actions button')[1] as HTMLButtonElement;

    moveDown.click();
    moveDown.click();
    expect(automationService.reorder).toHaveBeenCalledOnceWith('Bearer token', ['b', 'a']);
    expect(component.automations[0].automationId).toBe('a');
    request.error({ status: 503 });
    expect(component.automations[0].automationId).toBe('a');
    expect(component.errorMessage).toContain('Could not change the automation order');

    automationService.reorder.and.returnValue(of(undefined));
    moveDown.click();
    expect(component.automations.map(item => item.automationId)).toEqual(['b', 'a']);
    expect(component.statusMessage).toBe('Automation moved to position 2.');
  });
});
