import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router } from "@angular/router";
import { map } from "rxjs";
import { TranslatePipe } from "@ngx-translate/core";
import { ClothingCard } from "../../../shared/components/molecules/clothing-card/clothing-card";
import { UploadGarment } from "../../../shared/components/organisms/upload-garment/upload-garment";
import { Icon } from "../../../shared/components/atoms/icon/icons";
import { ClothingService } from "../../../core/services/clothing-service";
import { AuthService } from "../../../core/services/auht.service";
import { TopBar } from "../../../shared/components/molecules/top-bar/top-bar";
import { SideBar } from "../../../shared/components/molecules/side-bar/side-bar";
import { CategoriesFilter } from "../../../shared/components/molecules/categories-filter/categories-filter";
import { OutfitMaker } from "../../../shared/components/organisms/outfit-maker/outfit-maker";
import { MainNav } from "../../../shared/components/molecules/main-nav/main-nav";
import { LanguageSwitch } from "../../../shared/components/molecules/language-switch/language-switch";
import { ThemeSwitch } from "../../../shared/components/molecules/theme-switch/theme-switch";
import { ClosetShortcut, HomeOverview } from "../../../shared/components/organisms/home-overview/home-overview";
import { Landing } from "../../../shared/components/organisms/landing/landing";
import { DialogDirective } from "../../../shared/directives/dialog";

type Modal = "uploader" | "OutfitMaker" | "preview" | "profile" | "bulkDelete";

@Component({
  selector: "app-page",
  imports: [
    ClothingCard,
    UploadGarment,
    Icon,
    TopBar,
    SideBar,
    CategoriesFilter,
    OutfitMaker,
    MainNav,
    LanguageSwitch,
    ThemeSwitch,
    HomeOverview,
    Landing,
    DialogDirective,
    TranslatePipe,
  ],
  templateUrl: "./page.html",
  styleUrl: "./page.css",
  host: {
    "(document:keydown.escape)": "onEscape()",
    "(window:scroll)": "onScroll()",
    "(window:resize)": "onScroll()",
  },
})
export class Page {
  clothingService = inject(ClothingService);
  authService = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  idSelectedClot = signal<string>("");

  /** Deep-linkable section: `/` → home, `/?view=closet` → closet. */
  view = toSignal(
    this.route.queryParamMap.pipe(map((p) => (p.get("view") === "closet" ? "closet" : "home") as "home" | "closet")),
    { initialValue: "home" as const },
  );

  hasSelection = computed(() => this.clothingService.selectedItems().length > 0);

  /** Closet toolbar has reached the top and is now floating over the grid. */
  resultsStuck = signal(false);
  /** Far enough down that getting back to the top is a chore. */
  showToTop = signal(false);
  private resultsBar = viewChild<ElementRef<HTMLElement>>("resultsBar");
  private scrollFrame = 0;

  constructor() {
    // Selecting only makes sense in the closet grid.
    effect(() => {
      if (this.view() !== "closet") this.clothingService.exitSelection();
    });
    // Re-measure when the view swaps (home <-> closet) without a scroll.
    effect(() => {
      this.view();
      this.onScroll();
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.scrollFrame));
  }

  /** Scroll can fire many times per frame: measure once per frame. */
  onScroll() {
    if (this.scrollFrame) return;
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = 0;
      const y = window.scrollY;
      this.showToTop.set(y > window.innerHeight * 1.2);
      const bar = this.resultsBar()?.nativeElement;
      this.resultsStuck.set(!!bar && y > 0 && bar.getBoundingClientRect().top <= 0.5);
    });
  }

  scrollToTop() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    // Keyboard and screen-reader users land at the top too, not just the viewport.
    document.getElementById("main")?.focus({ preventScroll: true });
  }

  /** Picks the `_ONE` translation key for a single item. */
  plural(key: string, count: number) {
    return count === 1 ? `${key}_ONE` : key;
  }

  toggleSelection() {
    if (this.clothingService.selectionMode()) this.clothingService.exitSelection();
    else this.clothingService.enterSelection();
  }

  async confirmBulkDelete() {
    await this.clothingService.bulkDelete();
    this.closeModal();
    setTimeout(() => document.getElementById("select-toggle")?.focus());
  }

  isDesktop = computed(() => this.clothingService.windowWidth() >= 768);
  detailOpen = computed(() => this.clothingService.modalActive() === "preview" && this.idSelectedClot() !== "");

  openModal(modal: Modal) {
    // Reset flows when they open (not when they close), so a dialog keeps
    // its current content while its exit animation plays.
    if (modal === "uploader" || modal === "OutfitMaker") {
      this.clothingService.closeAiResponse();
      this.clothingService.resetUploader();
    }
    // A multi-photo batch keeps running in the background; reopening the
    // uploader shows it again until everything is saved or discarded.
    if (modal === "uploader" && !this.clothingService.batchHasWork()) {
      this.clothingService.resetBatch();
    }
    this.clothingService.activeModal(modal);
  }

  selectClot(id: string) {
    this.idSelectedClot.set(id);
    this.clothingService.modalActive.set("preview");
  }

  goToCloset(shortcut: ClosetShortcut) {
    this.clothingService.clearFilters();
    if (shortcut === "favorites") this.clothingService.filterByFavorite.set(true);
    if (shortcut === "laundry") this.clothingService.filterByDirty.set(true);
    this.router.navigate(["/"], { queryParams: { view: "closet" } });
  }

  async deleteSelected() {
    const garment = this.clothingService.savedGarment().find((g) => g.id === this.idSelectedClot());
    if (!garment) return;
    this.closeModal();
    await this.clothingService.deleteGarment(garment.id, garment.imageUrl);
  }

  closeModal() {
    this.clothingService.modalActive.set(null);
  }

  /** Escape closes whatever is open, even if focus has drifted to <body>. */
  onEscape() {
    if (this.clothingService.modalActive() !== null) this.closeModal();
    else if (this.clothingService.selectionMode()) this.clothingService.exitSelection();
  }

  /** Close only when the click lands on the dimmed backdrop itself. */
  onBackdrop(event: MouseEvent) {
    if (event.target === event.currentTarget) this.closeModal();
  }

  onDetailBackdrop(event: MouseEvent) {
    if (!this.isDesktop() && event.target === event.currentTarget) this.closeModal();
  }

  async signOut() {
    this.closeModal();
    await this.clothingService.signOut();
    this.router.navigate(["/"]);
  }
}
