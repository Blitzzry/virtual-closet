import { Component, EventEmitter, Input, Output } from "@angular/core";
import { ClothingService } from "../../../../core/services/clothing-service";
import { Icon } from "../../atoms/icon/icons";
import { TranslatePipe, TranslateService } from "@ngx-translate/core";

@Component({
  selector: "app-top-bar",
  imports: [Icon, TranslatePipe],
  templateUrl: "./top-bar.html",
  styleUrl: "./top-bar.css",
})
export class TopBar {
  constructor(
    public clothingService: ClothingService,
    private translate: TranslateService,
  ) {}

  @Input() userName?: string = "";
  @Input() view: "home" | "closet" = "home";
  @Output() openOutfitMaker = new EventEmitter<void>();
  @Output() upload = new EventEmitter<void>();
  @Output() profile = new EventEmitter<void>();

  get firstName(): string {
    return (this.userName ?? "").trim().split(/\s+/)[0] ?? "";
  }

  get initials(): string {
    const parts = (this.userName ?? "").trim().split(/\s+/).filter(Boolean);
    const letters = parts.slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
    return letters || "G";
  }

  get today(): string {
    const lang = this.translate.getCurrentLang() || "es";
    return new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  }

  outfitMaker() {
    this.openOutfitMaker.emit();
  }
}
