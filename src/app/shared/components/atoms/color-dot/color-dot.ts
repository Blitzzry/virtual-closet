import { Component, Input } from "@angular/core";

@Component({
  selector: "app-color-dot",
  imports: [],
  templateUrl: "./color-dot.html",
  styleUrl: "./color-dot.css",
})
export class ColorDot {
  @Input() colors: string[] | string = ["gray"];
  @Input() colorSize: string = "16px";
  /** Accessible name for the group, e.g. "Colores". */
  @Input() label: string | null = null;

  get list(): string[] {
    return Array.isArray(this.colors) ? this.colors : [this.colors];
  }
}
