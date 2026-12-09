import { Component, Input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../icon/icons';

const PHASE_INDEX: Record<string, number> = {
  zero: 0,
  first: 1,
  second: 2,
  fourth: 3,
};

@Component({
  selector: 'app-stepper-indicator',
  imports: [Icon, TranslatePipe],
  templateUrl: './stepper-indicator.html',
  styleUrl: './stepper-indicator.css',
})
export class StepperIndicator {
  @Input() phase: string = 'first';
  @Input() maxPhases: number | undefined = undefined;

  get steps(): number[] {
    const total = this.maxPhases ?? 4;
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  /** Index of the active step; equal to steps.length when everything is done. */
  get current(): number {
    if (this.phase === 'completed') return this.steps.length;
    return PHASE_INDEX[this.phase] ?? 0;
  }
}
