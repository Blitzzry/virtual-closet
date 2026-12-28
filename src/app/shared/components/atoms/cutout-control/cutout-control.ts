import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Cutout } from '../../../../core/models/interface';

/** Status of the background removal and the switch back to the original photo. */
@Component({
  selector: 'app-cutout-control',
  imports: [TranslatePipe],
  templateUrl: './cutout-control.html',
  styleUrl: './cutout-control.css',
})
export class CutoutControl {
  photo = input.required<Cutout>();
  disabled = input(false);
  /** Separated garment: "original photo" would be confused with the whole one. */
  split = input(false);
  toggled = output<void>();
}
