import { AfterViewInit, Directive, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output, booleanAttribute, inject } from '@angular/core';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Minimal accessible dialog behaviour:
 * role="dialog" + aria-modal, focus moves inside on open, Tab is trapped,
 * Escape emits `dismiss`, and focus returns to the trigger on close.
 * `[appDialog]="false"` keeps Escape + focus handling but drops the modal
 * semantics and focus trap (used for the inline desktop detail panel).
 */
@Directive({
  selector: '[appDialog]',
  host: {
    '[attr.role]': 'appDialog ? "dialog" : null',
    '[attr.aria-modal]': 'appDialog ? "true" : null',
    tabindex: '-1',
  },
})
export class DialogDirective implements AfterViewInit, OnDestroy {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);
  private previouslyFocused: HTMLElement | null = null;

  @Input({ transform: booleanAttribute }) appDialog = true;

  @Output() dismiss = new EventEmitter<void>();

  ngAfterViewInit(): void {
    this.previouslyFocused = document.activeElement as HTMLElement | null;
    // Wait a frame so @switch/@if content inside the dialog has rendered.
    requestAnimationFrame(() => {
      const first = this.focusables()[0];
      (first ?? this.el.nativeElement).focus({ preventScroll: true });
    });
  }

  ngOnDestroy(): void {
    if (this.previouslyFocused && document.contains(this.previouslyFocused)) {
      this.previouslyFocused.focus({ preventScroll: true });
    }
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.dismiss.emit();
      return;
    }
    if (event.key !== 'Tab' || !this.appDialog) return;

    const items = this.focusables();
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === this.el.nativeElement)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.el.nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (node) => node.offsetParent !== null || node === document.activeElement,
    );
  }
}
