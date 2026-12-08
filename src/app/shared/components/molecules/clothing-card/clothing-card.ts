import { booleanAttribute, Component, EventEmitter, Input, Output } from '@angular/core';
import { FavoriteButton } from '../../atoms/favorite-button/favorite-button';
import { ColorDot } from '../../atoms/color-dot/color-dot';
import { Badge } from '../../atoms/badge/badge';
import { SuggestedTags } from '../../atoms/suggested-tags/suggested-tags';
import { Icon } from '../../atoms/icon/icons';
import { ClothingCategory } from "../../../../core/models/interface"
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-clothing-card',
  imports: [Badge, ColorDot, FavoriteButton, SuggestedTags, Icon, TranslatePipe],
  templateUrl: './clothing-card.html',
  styleUrl: './clothing-card.css',
})
export class ClothingCard {
  @Input() colors: string[] = []
  @Input() name: string = ''
  @Input() category: ClothingCategory = '' as ClothingCategory
  @Input() imageUrl: string = ''
  @Input() style: string = ''
  @Input() tags: string[] = []
  @Input() isFavorite: boolean = false
  @Input() isDirty: boolean = false
  /** Closet is in multi-select mode: tapping the card toggles it. */
  @Input({ transform: booleanAttribute }) selectable = false
  @Input({ transform: booleanAttribute }) selected = false
  @Output() toggleSelect = new EventEmitter<void>()
  /** Long press on the photo starts multi-select with this card. */
  @Output() startSelect = new EventEmitter<void>()
  @Output() selectClot = new EventEmitter<void>()
  @Output() delGarment = new EventEmitter<void>()
  @Output() addFav = new EventEmitter<void>()
  @Output() drtyGrmnt = new EventEmitter<void>()
  
  addGrmtFav() {
    this.addFav.emit()
  }

  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressed = false;

  selClot() {
    if (this.longPressed) {
      this.longPressed = false;
      return;
    }
    if (this.selectable) this.toggleSelect.emit();
    else this.selectClot.emit();
  }

  /** Touch: hold ~450 ms on a photo to start selecting (Photos-style). */
  onPressStart(event: PointerEvent) {
    if (this.selectable || event.pointerType === 'mouse') return;
    this.cancelPress();
    this.pressTimer = setTimeout(() => {
      this.longPressed = true;
      navigator.vibrate?.(10);
      this.startSelect.emit();
    }, 450);
  }

  /** Keep the browser's image menu from opening on a touch long press. */
  onContextMenu(event: Event) {
    if (this.pressTimer || this.longPressed) event.preventDefault();
  }

  cancelPress() {
    if (this.pressTimer) clearTimeout(this.pressTimer);
    this.pressTimer = null;
  }

  deleteGarment() {
    this.delGarment.emit();
  }

  dirtyGarment() {
    this.drtyGrmnt.emit()
  }

}
