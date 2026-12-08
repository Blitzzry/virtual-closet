import { Component, EventEmitter, Input, Output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../atoms/icon/icons';

@Component({
  selector: 'app-main-nav',
  imports: [RouterLink, Icon, TranslatePipe],
  templateUrl: './main-nav.html',
  styleUrl: './main-nav.css',
})
export class MainNav {
  @Input() active: 'home' | 'closet' = 'home';
  @Output() upload = new EventEmitter<void>();
  @Output() outfit = new EventEmitter<void>();
  @Output() profile = new EventEmitter<void>();
}
