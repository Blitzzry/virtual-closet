import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../atoms/icon/icons';
import { LanguageSwitch } from '../../molecules/language-switch/language-switch';
import { ThemeSwitch } from '../../molecules/theme-switch/theme-switch';

@Component({
  selector: 'app-landing',
  imports: [RouterLink, Icon, TranslatePipe, LanguageSwitch, ThemeSwitch],
  templateUrl: './landing.html',
  styleUrl: './landing.css',
})
export class Landing {
  heroImages = [
    'images/trench-coat.jpg',
    'images/satin-button-up.jpg',
    'images/straight-jeans.jpg',
    'images/leather-tote.jpg',
  ];
}
