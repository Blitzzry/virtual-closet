import { Component, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../../atoms/icon/icons';

@Component({
  selector: 'app-language-switch',
  imports: [Icon, TranslatePipe],
  templateUrl: './language-switch.html',
  styleUrl: './language-switch.css',
})
export class LanguageSwitch {
  private translate = inject(TranslateService);
  current = this.translate.currentLang;

  languages = [
    { code: 'es', name: 'Español' },
    { code: 'en', name: 'English' },
  ] as const;

  change(lang: 'es' | 'en') {
    this.translate.use(lang);
    localStorage.setItem('language', lang);
  }
}
