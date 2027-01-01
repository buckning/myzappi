import { ChangeDetectionStrategy, Component, DOCUMENT, EventEmitter, inject, Input, Output } from '@angular/core';

@Component({
  selector: 'app-floating-header',
  templateUrl: './floating-header.component.html',
  styleUrls: ['./floating-header.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class FloatingHeaderComponent {
  private readonly document = inject(DOCUMENT);

  @Input() logoUrl = 'assets/images/myzappi-icon-floating-bar.png';
  @Input() showNavigation = false;
  @Output() logoutClicked = new EventEmitter<void>();

  sectionLink(section: string): string {
    // A fragment-only href resolves against <base> and can drop the current query.
    const url = new URL(this.document.URL);
    url.hash = section;
    return url.href;
  }

  onLogout(): void {
    this.logoutClicked.emit();
  }
}
