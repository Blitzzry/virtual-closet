import { Component, computed, EventEmitter, Output, signal, } from '@angular/core';
import { UploadZone } from '../../molecules/upload-zone/upload-zone';
import { StepperIndicator } from '../../atoms/stepper-indicator/stepper-indicator';
import { ClothingItem, ClothingCategory, AiAnswer } from '../../../../core/models/interface';
import { ColorDot } from '../../atoms/color-dot/color-dot';
import { CutoutControl } from '../../atoms/cutout-control/cutout-control';
import { Badge } from '../../atoms/badge/badge';
import { SuggestedTags } from '../../atoms/suggested-tags/suggested-tags';
import { FormsModule } from '@angular/forms';
import { Icon } from '../../atoms/icon/icons';
import { ClothingService } from '../../../../core/services/clothing-service';
import { TranslatePipe } from '@ngx-translate/core';
import { BatchUpload } from '../batch-upload/batch-upload';

@Component({
  selector: 'app-upload-garment',
  imports: [BatchUpload, UploadZone, StepperIndicator, Badge, ColorDot, CutoutControl, SuggestedTags, Icon, FormsModule, TranslatePipe],
  templateUrl: './upload-garment.html',
  styleUrl: './upload-garment.css',
})
export class UploadGarment {
  constructor(public clothingService: ClothingService) {}
  aiPhoto: string = '';
  editing: boolean = false;
  categoryTypes: ClothingCategory[] = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'accessories']
  @Output() close = new EventEmitter<void>();

  closeModal() {
    this.close.emit();
  }

  categoryLabels: Record<ClothingCategory, string> = {
    tops: 'CATEGORIES.TOPS',
    bottoms: 'CATEGORIES.BOTTOMS',
    dresses: 'CATEGORIES.DRESSES',
    outerwear: 'CATEGORIES.OUTERWEAR',
    shoes: 'CATEGORIES.SHOES',
    accessories: 'CATEGORIES.ACCESSORIES',
  };

  /** Stepper: 1 pick photo · 2 AI scan · 3 review · 4 saved */
  phase = computed(() => {
    const svc = this.clothingService;
    if (svc.upldGarmentStep() === 'batch') {
      const c = svc.batchCounts();
      if (svc.batchPending() > 0) return 'first';
      if (c.saved > 0 && c.ready === 0 && c.saving === 0) return 'completed';
      return 'second';
    }
    switch (svc.upldGarmentStep()) {
      case 'loading': return 'first';
      case 'result': return 'second';
      case 'added': return 'completed';
      default: return 'zero';
    }
  });

  /** Garment without background, unless there is no cutout or the user prefers the original. */
  photoUrl = computed(() => {
    const { cutoutUrl, useOriginal } = this.clothingService.photo();
    return cutoutUrl && !useOriginal ? cutoutUrl : this.clothingService.base64Image();
  });

  aiAnswerInfo = computed(() => {
    return this.clothingService.aiAnswer()
  })

  async onFileSelected(photo: any) {
    await this.clothingService.onFileSelected(photo)
    try {
      const response = await this.clothingService.aiAnswer()
    } catch (error) {
      console.log('error')
    }
  }
  saveGarment(event: ClothingItem) {
    this.clothingService.saveGarment(event)
  }

  onInput(event: Event) {
    const input = event.target as HTMLInputElement;
    input.style.width = input.value.length + 3 + 'ch';
  }

  toggleEdit() {
    this.editing = !this.editing
  }
  
  anotherOne() {
    this.editing = false
    this.clothingService.resetUploader()
  }
}
