import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, inject, Input, OnInit, Output, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map, of, switchMap } from 'rxjs';
import { Device } from '../device.interface';
import { deviceClassLabel } from '../automation-labels';
import { MYZAPPI_API, myzappiOptions } from '../myzappi-api';
import { LibbiPanelComponent } from '../libbi-panel/libbi-panel.component';
import { RegisterPanelComponent } from '../register-panel/register-panel.component';
import { SchedulesPanelComponent } from '../schedules-panel/schedules-panel.component';
import { TariffPanelComponent } from '../tariff-panel/tariff-panel.component';

@Component({
  selector: 'app-logged-in-content',
  templateUrl: './logged-in-content.component.html',
  styleUrls: ['./logged-in-content.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class LoggedInContentComponent implements OnInit {
  @Input() bearerToken = '';
  @Output() readonly logoutEvent = new EventEmitter<void>();
  @ViewChild(TariffPanelComponent) private tariffEditor?: TariffPanelComponent;
  @ViewChild(SchedulesPanelComponent) private schedulesEditor?: SchedulesPanelComponent;
  @ViewChild(RegisterPanelComponent) private registration?: RegisterPanelComponent;
  @ViewChildren(LibbiPanelComponent) private libbiPanels?: QueryList<LibbiPanelComponent>;

  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private discoveryPending = false;
  private selectedSerialNumber = '';

  registered: boolean | null = null;
  devices: Device[] = [];
  loadingDevices = true;
  disconnecting = false;
  discoveryConfirmed = false;
  hubError = '';
  hubNotice = '';
  tariffRevision = 0;

  get dashboardReady(): boolean {
    return this.registered === true && !this.discoveryPending;
  }

  get hasOpenDraft(): boolean {
    const registration = this.registration;
    return !!this.tariffEditor?.draft || this.schedulesEditor?.creating === true ||
      (!!registration && !registration.registrationComplete && (registration.serialNumberValid || registration.apiKeyValid)) ||
      (this.libbiPanels?.some(panel => !!panel.email || !!panel.password) ?? false);
  }

  get activeSerialNumber(): string | undefined {
    return (this.devices.find(device => device.serialNumber === this.selectedSerialNumber) ?? this.devices[0])?.serialNumber;
  }

  ngOnInit(): void {
    this.getDeploymentDetails();
  }

  selectDevice(serialNumber: string): void {
    this.selectedSerialNumber = serialNumber;
  }

  getDeploymentDetails(refreshed = false): void {
    this.loadingDevices = true;
    this.hubError = '';
    const options = myzappiOptions(this.bearerToken);
    this.http.get<Device[]>(`${MYZAPPI_API}/v2/hub`, options).pipe(
      switchMap(devices => devices.length > 0 || this.registered === true
        ? of({ devices, hubRegistered: true })
        : this.http.get<{ hubRegistered: boolean }>(`${MYZAPPI_API}/account/summary`, options)
          .pipe(map(({ hubRegistered }) => ({ devices, hubRegistered })))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: ({ devices, hubRegistered }) => {
        this.loadingDevices = false;
        const previousSerialNumber = this.activeSerialNumber;
        this.devices = devices;
        this.selectedSerialNumber = devices.find(device => device.serialNumber === previousSerialNumber)?.serialNumber ?? devices[0]?.serialNumber ?? '';
        this.registered = hubRegistered;
        if (this.discoveryPending && hubRegistered) {
          this.discoveryConfirmed = true;
          this.discoveryPending = false;
        }
        if (refreshed) {
          this.hubNotice = 'Device list refreshed.';
        }
      },
      error: () => this.handleHubError('Couldn’t load your devices. You can retry the device list.')
    });
  }

  registeredEvent(): void {
    this.registered = true;
    this.discoveryPending = true;
    this.getDeploymentDetails();
  }

  refreshDeploymentDetails(): void {
    if (this.loadingDevices || this.disconnecting) {
      return;
    }
    this.loadingDevices = true;
    this.hubError = '';
    this.hubNotice = '';
    this.http.post(`${MYZAPPI_API}/hub/refresh`, '', myzappiOptions(this.bearerToken))
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => this.getDeploymentDetails(true),
        error: () => this.handleHubError('Couldn’t refresh your devices. Try again.')
      });
  }

  tariffChangeEvent(): void {
    this.tariffRevision++;
  }

  deviceDisplayName(device: Device): string {
    return deviceClassLabel(device.deviceClass);
  }

  deviceTankNames(device: Device): string[] {
    return [device.tank1Name, device.tank2Name]
      .filter((name): name is string => !!name && name.trim().length > 0);
  }

  hasZappiDevice(): boolean {
    return this.devices.some(device => device.deviceClass === 'ZAPPI');
  }

  disconnectHub(): void {
    if (this.disconnecting || this.loadingDevices || !this.registered) {
      return;
    }
    this.disconnecting = true;
    this.hubError = '';
    this.hubNotice = '';
    this.http.delete(`${MYZAPPI_API}/hub`, myzappiOptions(this.bearerToken))
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.disconnecting = false;
          this.registered = false;
          this.devices = [];
          this.discoveryConfirmed = false;
          this.discoveryPending = false;
          this.selectedSerialNumber = '';
        },
        error: () => this.handleHubError('Couldn’t disconnect your hub. Your device list is still available.')
      });
  }

  private handleHubError(message: string): void {
    this.loadingDevices = false;
    this.disconnecting = false;
    this.hubError = message;
  }
}
