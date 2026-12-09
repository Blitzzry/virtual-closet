import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Icon } from '../icon/icons';

@Component({
  selector: 'app-favorite-button',
  imports: [Icon],
  templateUrl: './favorite-button.html',
  styleUrl: './favorite-button.css',
})
export class FavoriteButton {
  @Input() isFavorite: boolean = false;
  @Input() size: string = 'sm';
  @Input() padding: string = '';
  /** Accessible name; state is exposed through aria-pressed. */
  @Input() label: string = 'Favorite';
  @Output() btnAction = new EventEmitter<void>()

  selectFavorite() {
    this.btnAction.emit()
  }
}
