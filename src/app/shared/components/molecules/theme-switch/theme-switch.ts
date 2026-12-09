import { Component, booleanAttribute, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../atoms/icon/icons';
import { ThemePreference, ThemeService } from '../../../../core/services/theme.service';

/**
 * Full: three-way segmented control (System / Light / Dark) for settings.
 * Compact: a single 44px button that flips light <-> dark, for tight headers.
 */
@Component({
  selector: 'app-theme-switch',
  imports: [Icon, TranslatePipe],
  templateUrl: './theme-switch.html',
  styleUrl: './theme-switch.css',
})
export class ThemeSwitch {
  protected themes = inject(ThemeService);
  compact = input(false, { transform: booleanAttribute });

  readonly options = [
    { value: 'system', icon: 'device', label: 'THEME.SYSTEM' },
    { value: 'light', icon: 'sun-line', label: 'THEME.LIGHT' },
    { value: 'dark', icon: 'moon', label: 'THEME.DARK' },
  ] as const satisfies readonly { value: ThemePreference; icon: string; label: string }[];
}
