import { Component, EventEmitter, Output, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ClothingService } from '../../../../core/services/clothing-service';
import { ClothingCategory } from '../../../../core/models/interface';
import { Icon } from '../../atoms/icon/icons';

const CATEGORY_LABELS: Record<ClothingCategory, string> = {
  tops: 'CATEGORIES.TOPS',
  bottoms: 'CATEGORIES.BOTTOMS',
  dresses: 'CATEGORIES.DRESSES',
  outerwear: 'CATEGORIES.OUTERWEAR',
  shoes: 'CATEGORIES.SHOES',
  accessories: 'CATEGORIES.ACCESSORIES',
};

export type ClosetShortcut = 'all' | 'favorites' | 'laundry';

@Component({
  selector: 'app-home-overview',
  imports: [Icon, TranslatePipe],
  templateUrl: './home-overview.html',
  styleUrl: './home-overview.css',
})
export class HomeOverview {
  clothingService = inject(ClothingService);

  @Output() outfit = new EventEmitter<void>();
  @Output() upload = new EventEmitter<void>();
  @Output() selectGarment = new EventEmitter<string>();
  @Output() openCloset = new EventEmitter<ClosetShortcut>();

  garments = this.clothingService.savedGarment;
  favorites = computed(() => this.garments().filter((g) => g.isFavorite).length);
  laundry = computed(() => this.garments().filter((g) => g.isDirty).length);

  /** Newest first — items are appended on upload. */
  recent = computed(() => [...this.garments()].reverse().slice(0, 4));

  /** Up to three clean garments, favourites first, for the AI tile collage. */
  collage = computed(() => {
    const clean = this.garments().filter((g) => !g.isDirty);
    return [...clean.filter((g) => g.isFavorite), ...clean.filter((g) => !g.isFavorite)].slice(0, 3);
  });

  categoryRows = computed(() => {
    const counts = this.clothingService.categoryCount();
    const max = Math.max(1, ...Object.values(counts));
    return (Object.keys(CATEGORY_LABELS) as ClothingCategory[]).map((key) => ({
      key,
      label: CATEGORY_LABELS[key],
      count: counts[key] ?? 0,
      // Keep a sliver visible for empty categories (2%).
      scale: Math.max(0.02, (counts[key] ?? 0) / max),
    }));
  });
}
