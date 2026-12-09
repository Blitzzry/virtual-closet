import { Component, DOCUMENT, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html'
})
export class App {
  translate = inject(TranslateService);
  private document = inject(DOCUMENT);
  // Eager: keeps <html data-theme> in sync with the OS setting from boot.
  private theme = inject(ThemeService);

  constructor() {
    const savedLang = localStorage.getItem('language');
    const browserLang = this.translate.getBrowserLang();
    const lang = savedLang || (browserLang === 'es' ? 'es' : 'en');

    // Keep <html lang> in sync so screen readers use the right pronunciation.
    this.translate.onLangChange
      .pipe(takeUntilDestroyed())
      .subscribe(({ lang }) => (this.document.documentElement.lang = lang));

    this.translate.setFallbackLang('en');
    this.translate.use(lang);
    this.document.documentElement.lang = lang;
  }
}
