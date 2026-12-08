import { Component, computed, EventEmitter, OnDestroy, OnInit, Output, Renderer2 } from "@angular/core";
import { Icon } from "../../atoms/icon/icons";
import { ClothingService } from "../../../../core/services/clothing-service";
import { StylesList } from "../../../../core/models/interface";
import { StepperIndicator } from "../../atoms/stepper-indicator/stepper-indicator";
import { ClothingCard } from "../../molecules/clothing-card/clothing-card";
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: "app-outfit-maker",
  imports: [Icon, StepperIndicator, ClothingCard, TranslatePipe],
  templateUrl: "./outfit-maker.html",
  styleUrl: "./outfit-maker.css",
})
export class OutfitMaker implements OnInit, OnDestroy {
  constructor(public clothingService: ClothingService, private renderer: Renderer2) {}
  @Output() close = new EventEmitter<void>()
  tagsSelected: string[] = [];
  styleSelected: StylesList = "" as StylesList;
  weatherSelected: string = "";
  tagsList = computed(() => {
    return this.clothingService.savedGarment().reduce((acc, ele) => {
      ele.tags.map((el) => {
        acc.includes(el) ? "" : acc.push(el);
      });
      return acc;
    }, [] as string[]);
  });

  closeModal(){
    this.close.emit()
  }

  phase = computed(() => {
    const step = this.clothingService.outfitMakrStep();
    return step === 'result' ? 'completed' : step === 'isLoading' ? 'first' : 'zero';
  });

  weatherIcon(value: string): 'sun' | 'cloud' | 'snowflake' {
    return value === 'sun' || value === 'cloud' || value === 'snowflake' ? value : 'cloud';
  }

  weatherLabel(value: string): string {
    return value === 'sun' ? 'OUTFIT.WEATHER_HOT' : value === 'snowflake' ? 'OUTFIT.WEATHER_COLD' : 'OUTFIT.WEATHER_MILD';
  }

  aiOutfit = computed(() => {
    return this.clothingService.outfitMakerResponse();
  });

  addTag(tag: string) {
    if (this.tagsSelected.includes(tag)) {
      this.tagsSelected = this.tagsSelected.filter((el) => el !== tag);
    } else if (this.tagsSelected.length < 3) {
      this.tagsSelected = [...this.tagsSelected, tag];
    }
  }

  ngOnInit(): void {
    this.renderer.addClass(document.body, 'no-scroll');
  }

  ngOnDestroy(): void {
    this.renderer.removeClass(document.body, 'no-scroll');
  }
}
