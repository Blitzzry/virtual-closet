import { DestroyRef, DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'theme';
/** Must match --color-cream in each theme (browser chrome / status bar). */
const CHROME_COLOR: Record<Theme, string> = { light: '#FAF8F5', dark: '#14110D' };

/**
 * Owns the colour theme. "system" follows prefers-color-scheme live; an
 * explicit choice is stored. The inline script in index.html applies the
 * same rules before first paint, so this only has to keep things in sync.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private document = inject(DOCUMENT);
  private media = this.document.defaultView?.matchMedia('(prefers-color-scheme: dark)');
  private systemDark = signal(this.media?.matches ?? false);

  readonly preference = signal<ThemePreference>(this.readPreference());
  readonly theme = computed<Theme>(() => {
    const pref = this.preference();
    if (pref === 'system') return this.systemDark() ? 'dark' : 'light';
    return pref;
  });

  constructor() {
    const onChange = (e: MediaQueryListEvent) => this.systemDark.set(e.matches);
    this.media?.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener('change', onChange));

    effect(() => this.apply(this.theme()));
  }

  set(pref: ThemePreference) {
    this.preference.set(pref);
    try {
      if (pref === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  }

  /** One-tap switch to the opposite of what is showing now. */
  toggle() {
    this.set(this.theme() === 'dark' ? 'light' : 'dark');
  }

  private apply(theme: Theme) {
    const root = this.document.documentElement;
    if (root.dataset['theme'] === theme) return;
    // Swap every colour at once: without this, components with their own
    // colour transitions fade at different speeds and the page looks patchy.
    root.classList.add('theme-switching');
    root.dataset['theme'] = theme;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => root.classList.remove('theme-switching')),
    );
    this.document
      .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      ?.setAttribute('content', CHROME_COLOR[theme]);
  }

  private readPreference(): ThemePreference {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch {
      return 'system';
    }
  }
}
