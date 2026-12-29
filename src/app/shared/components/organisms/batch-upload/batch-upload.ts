import { Component, computed, EventEmitter, inject, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { BatchEntry, BatchStatus, ClothingCategory, ClothingItem } from '../../../../core/models/interface';
import { ClothingService } from '../../../../core/services/clothing-service';
import { Badge } from '../../atoms/badge/badge';
import { ColorDot } from '../../atoms/color-dot/color-dot';
import { CutoutControl } from '../../atoms/cutout-control/cutout-control';
import { Icon } from '../../atoms/icon/icons';
import { SuggestedTags } from '../../atoms/suggested-tags/suggested-tags';

/** Entries the user can open to check the AI result. */
const OPENABLE: BatchStatus[] = ['ready', 'rejected', 'error', 'saved'];

@Component({
  selector: 'app-batch-upload',
  imports: [NgTemplateOutlet, Badge, ColorDot, CutoutControl, SuggestedTags, Icon, FormsModule, TranslatePipe],
  templateUrl: './batch-upload.html',
  styleUrl: './batch-upload.css',
})
export class BatchUpload {
  svc = inject(ClothingService);
  @Output() close = new EventEmitter<void>();

  categoryTypes: ClothingCategory[] = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'accessories'];
  categoryLabels: Record<ClothingCategory, string> = {
    tops: 'CATEGORIES.TOPS',
    bottoms: 'CATEGORIES.BOTTOMS',
    dresses: 'CATEGORIES.DRESSES',
    outerwear: 'CATEGORIES.OUTERWEAR',
    shoes: 'CATEGORIES.SHOES',
    accessories: 'CATEGORIES.ACCESSORIES',
  };

  statusLabels: Record<BatchStatus, string> = {
    queued: 'MODAL_UPLOAD.BATCH.STATUS.QUEUED',
    waiting: 'MODAL_UPLOAD.BATCH.STATUS.WAITING',
    analyzing: 'MODAL_UPLOAD.BATCH.STATUS.ANALYZING',
    ready: 'MODAL_UPLOAD.BATCH.STATUS.READY',
    rejected: 'MODAL_UPLOAD.BATCH.STATUS.REJECTED',
    error: 'MODAL_UPLOAD.BATCH.STATUS.ERROR',
    saving: 'MODAL_UPLOAD.BATCH.STATUS.SAVING',
    saved: 'MODAL_UPLOAD.BATCH.STATUS.SAVED',
  };

  selectedKey = signal<string | null>(null);
  /** Editable copy of the open garment; written back on "save changes". */
  draft: ClothingItem | null = null;

  entries = this.svc.batch;
  counts = this.svc.batchCounts;
  /** Photos, not garments: one photo can be split into several entries. */
  total = this.svc.batchPhotos;
  hasSplit = computed(() => this.entries().some((e) => e.split && e.status === 'ready'));
  analyzed = computed(() => this.total() - this.svc.batchPending());
  saving = computed(() => this.counts().saving > 0);
  allSaved = computed(() => {
    const c = this.counts();
    return c.saved > 0 && this.svc.batchPending() === 0 && c.ready === 0 && c.saving === 0;
  });
  canAddMore = computed(() => this.total() < this.svc.BATCH_MAX && !this.saving());

  selected = computed(() => this.entries().find((e) => e.key === this.selectedKey()));
  openable = computed(() => this.entries().filter((e) => OPENABLE.includes(e.status)));
  position = computed(() => this.openable().findIndex((e) => e.key === this.selectedKey()));

  /** Same name and category as something already in the closet. */
  duplicates = computed(() => {
    const norm = (s: string) => s.trim().toLocaleLowerCase();
    const closet = this.svc.savedGarment();
    const keys = new Set<string>();
    for (const e of this.entries()) {
      if (e.status !== 'ready' || !e.item) continue;
      const item = e.item;
      if (closet.some((g) => g.category === item.category && norm(g.name) === norm(item.name))) {
        keys.add(e.key);
      }
    }
    return keys;
  });

  /** Picks the `_ONE` translation key for a single item. */
  plural(key: string, count: number) {
    return count === 1 ? `${key}_ONE` : key;
  }

  statusLabel(e: BatchEntry) {
    if (e.status === 'ready' && e.errorKey) return 'MODAL_UPLOAD.BATCH.STATUS.NOT_SAVED';
    return this.statusLabels[e.status];
  }

  /** A garment whose save failed is still "ready" but shown in red. */
  chipStatus(e: BatchEntry) {
    return e.status === 'ready' && e.errorKey ? 'error' : e.status;
  }

  isOpenable(e: BatchEntry) {
    return OPENABLE.includes(e.status);
  }

  secondsLeft(e: BatchEntry) {
    return Math.max(0, Math.ceil(((e.retryAt ?? 0) - this.svc.now()) / 1000));
  }

  open(e: BatchEntry) {
    if (!this.isOpenable(e)) return;
    this.draft = e.item ? { ...e.item, colors: [...e.item.colors], tags: [...e.item.tags] } : null;
    this.selectedKey.set(e.key);
    this.focus('batch-back');
  }

  /** Go to the previous/next photo that can be reviewed. */
  step(dir: -1 | 1) {
    this.commitDraft();
    const list = this.openable();
    const next = list[this.position() + dir];
    if (next) this.open(next);
  }

  backToSummary() {
    const key = this.selectedKey();
    this.selectedKey.set(null);
    this.draft = null;
    this.focus(key ? `batch-row-${key}` : 'dialog-title');
  }

  saveChanges() {
    this.commitDraft();
    this.backToSummary();
  }

  commitDraft() {
    const e = this.selected();
    if (e && e.status === 'ready' && this.draft) {
      this.svc.updateBatchItem(e.key, this.draft);
    }
  }

  discard(e: BatchEntry) {
    const wasOpen = this.selectedKey() === e.key;
    this.svc.discardBatchEntry(e.key);
    if (wasOpen) {
      this.selectedKey.set(null);
      this.draft = null;
    }
    this.focus('dialog-title');
  }

  undo() {
    const key = this.svc.lastDiscarded()?.entry.key;
    this.svc.undoDiscard();
    if (key) this.focus(`batch-row-${key}`);
  }

  retry(e: BatchEntry) {
    this.svc.retryBatchEntry(e.key);
    if (this.selectedKey() === e.key) this.backToSummary();
  }

  saveAll() {
    this.svc.saveBatch();
  }

  addMore(event: Event) {
    this.svc.onFilesSelected(event);
  }

  finish() {
    this.svc.resetBatch();
    this.close.emit();
  }

  private focus(id: string) {
    setTimeout(() => document.getElementById(id)?.focus({ preventScroll: id === 'dialog-title' }));
  }
}
