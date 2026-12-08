import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { StepperIndicator } from './stepper-indicator';

describe('StepperIndicator', () => {
  let component: StepperIndicator;
  let fixture: ComponentFixture<StepperIndicator>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StepperIndicator],
      providers: [provideTranslateService()],
    }).compileComponents();

    fixture = TestBed.createComponent(StepperIndicator);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
