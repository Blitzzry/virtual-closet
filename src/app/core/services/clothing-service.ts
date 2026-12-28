import { computed, effect, Injectable, signal } from "@angular/core";
import {
  AiAnswer,
  BatchEntry,
  BatchStatus,
  ClothingCategory,
  ClothingItem,
  Cutout,
  OutfitMakerInterface,
  StylesList,
} from "../models/interface";
import { cropGarments, DetectedGarment, garmentsIn, toSquareDataUrl } from "../utils/garment-split";
import { GarmentRepository } from "./garment-repository";
import { AuthService } from "./auht.service";
import { BackgroundRemovalService } from "./background-removal.service";
import { debounceTime, fromEvent } from "rxjs";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { SupabaseService } from "./supabase.service";
import { TranslateService } from "@ngx-translate/core";

@Injectable({
  providedIn: "root",
})
export class ClothingService {
  constructor(
    private garmentRep: GarmentRepository,
    private authService: AuthService,
    public supabase: SupabaseService,
    private translate: TranslateService,
    private background: BackgroundRemovalService,
  ) {
    fromEvent(window, "resize")
      .pipe(
        debounceTime(150),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.windowWidth.set(window.innerWidth);
      });
    effect(() => {
      // Lock page scroll while a dialog is open. The detail panel is inline on
      // desktop (>= 768px, Tailwind `md`), so it only locks on mobile.
      const modal = this.modalActive();
      const isDesktop = this.windowWidth() >= 768;
      document.body.classList.toggle(
        "overflow-hidden",
        modal !== null && !(modal === "preview" && isDesktop),
      );
    });
    // Load the closet when the user signs in. This used to live in the effect
    // above, so every modal open/close or resize re-downloaded the whole list
    // and silently replaced what was on screen.
    effect(() => {
      if (authService.userIsLoggedIn()) {
        garmentRep.getAllClots()
          .then((data) => this.savedGarment.set(data))
          .catch((err) => console.error("Could not load closet", err));
      }
    });
  }

  outfitMakerResponse = signal<OutfitMakerInterface>(
    {} as OutfitMakerInterface,
  );
  paramsSelected = {
    tags: [""],
    style: "",
    tempt: "",
    notesInput: "",
  };
  filterByDirty = signal<boolean>(false);
  filterByFavorite = signal<boolean>(false);
  aiAnswer = signal<AiAnswer>({} as AiAnswer);
  stateUploader = signal<"idle" | "result" | "added">("idle");
  base64Image = signal<string>("");
  savedGarment = signal<ClothingItem[]>([]);
  isLoading = signal<boolean>(false);
  imageName: string = "";
  clothAdded = signal<boolean>(false);
  compressedBlob: Blob | null = null;
  windowWidth = signal<number>(window.innerWidth);
  selectedCategories = signal<Set<ClothingCategory>>(new Set());
  modalActive = signal<"uploader" | "OutfitMaker" | "preview" | "profile" | "bulkDelete" | null>(null);
  formRequests = signal<Set<ClothingCategory>>(new Set());
  styleList: StylesList[] = [
    "Casual",
    "Old Money",
    "Streetwear",
    "Formal",
    "Coquette",
    "Y2K",
    "Minimalist",
    "Gothic",
    "Athletic",
    "Boho",
    "Preppy",
    "Grunge",
    "Elegant",
    "Vintage",
    "Business Casual",
  ];

  activeModal(modal: "uploader" | "OutfitMaker" | "preview" | "profile" | "bulkDelete" | null) {
    this.modalActive.set(modal);
    // Get the background-removal model ready while the user picks photos.
    if (modal === "uploader") this.background.warmUp();
  }

  toggleCategory(cat: ClothingCategory, counter: number) {
    if (counter == 0) {
    } else {
      this.selectedCategories.update((current) => {
        const next = new Set(current);
        if (next.has(cat)) {
          next.delete(cat);
        } else {
          next.add(cat);
        }
        return next;
      });
    }
  }

  clearFilters() {
    this.selectedCategories.set(new Set());
    this.filterByFavorite.set(false);
    this.filterByDirty.set(false);
  }

  async addGarmentFav(id: string) {
    this.savedGarment.update((clts) =>
      clts.map((clt) =>
        clt.id == id ? { ...clt, isFavorite: !clt.isFavorite } : clt
      )
    );
    await this.garmentRep.updateGarment(
      id,
      this.savedGarment().filter((el) => el.id == id)[0],
    );
  }

  closeAiResponse() {
    this.outfitMakerResponse.set({} as OutfitMakerInterface);
    this.aiAnswer.set({} as AiAnswer);
  }

  async addToLaundry(id: string) {
    this.savedGarment.update((clts) =>
      clts.map((clt) => clt.id == id ? { ...clt, isDirty: !clt.isDirty } : clt)
    );
    await this.garmentRep.updateGarment(
      id,
      this.savedGarment().filter((el) => el.id == id)[0],
    );
  }

  async saveEdit(id: string, event: ClothingItem) {
    await this.garmentRep.updateGarment(id, event);
    this.savedGarment.update((clts) =>
      clts.map((clt) => clt.id === id ? { ...event } : clt)
    );
  }

  outfitMakrStep = computed(() => {
    if (this.outfitMakerResponse().outfitItemIds?.length !== undefined) {
      return "result";
    }
    if (this.isLoading() == true) {
      return "isLoading";
    } else {
      return "idle";
    }
  });

  async signOut() {
    await this.authService.signOut();
    this.savedGarment.set([]);
  }

  upldGarmentStep = computed(() => {
    // Stay on the batch screen while the last discarded photo can be restored.
    if (this.batch().length > 0 || this.lastDiscarded()) {
      return "batch";
    }
    if (this.aiAnswer().isGarment !== undefined && this.clothAdded() == false) {
      return "result";
    }
    if (this.isLoading() == true) {
      return "loading";
    }
    if (this.clothAdded() == true) {
      return "added";
    } else {
      return "idle";
    }
  });

  filteredClots = computed(() => {
    return this.savedGarment().filter((el) =>
      (!this.filterByFavorite() || el.isFavorite) &&
      (!this.filterByDirty() || el.isDirty) &&
      (this.selectedCategories().size === 0 ||
        this.selectedCategories().has(el.category))
    );
  });

  categoryCount = computed(() => {
    const initialValue: Record<ClothingCategory, number> = {
      tops: 0,
      bottoms: 0,
      dresses: 0,
      outerwear: 0,
      shoes: 0,
      accessories: 0,
    };
    return this.savedGarment().reduce((acc, garment) => {
      acc[garment.category] = acc[garment.category] + 1;
      return acc;
    }, {} = initialValue);
  });

  /** True while the single-photo save is in flight. */
  savingGarment = signal<boolean>(false);
  /** Shown under the save button when Supabase rejects the garment. */
  saveError = signal<boolean>(false);

  /**
   * Only shows "saved" once Supabase has the image and the row. It used to
   * show it first and add the card optimistically; when the upload failed the
   * card vanished on the next reload of the list and nobody saw an error.
   */
  async saveGarment(event: ClothingItem) {
    if (this.savingGarment()) return;
    this.savingGarment.set(true);
    this.saveError.set(false);
    try {
      if (this.photo().cutoutState === "working") await this.settle(this.photoCutout);
      const { cutout, cutoutUrl, useOriginal } = this.photo();
      const useCutout = cutout !== null && !useOriginal;
      const bucketPath = await this.garmentRep.insertClots(
        event,
        this.authService.currentUser()?.id,
        useCutout ? cutout : this.compressedBlob,
        this.imageName,
      );
      const imageUrl = useCutout ? cutoutUrl! : event.imageUrl;
      this.savedGarment.update((list) => [...list, { ...event, imageUrl, bucketPath }]);
      this.clothAdded.set(true);
    } catch (err) {
      console.error("Could not save garment", err);
      this.saveError.set(true);
    } finally {
      this.savingGarment.set(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Background removal
  //
  // Runs on the device while the AI analyzes the original photo, so it never
  // delays the analysis. If it fails or looks wrong, the original is kept.
  // ---------------------------------------------------------------------------
  /** How long "save" waits for a cutout before storing the original. */
  private readonly CUTOUT_SAVE_WAIT = 20_000;
  private readonly NO_CUTOUT: Cutout = {
    cutoutState: "none", cutout: null, cutoutUrl: null, useOriginal: false,
  };

  /** Cutout of the photo in the one-by-one flow. */
  photo = signal<Cutout>(this.NO_CUTOUT);
  private photoCutout: Promise<void> = Promise.resolve();

  private toCutout(blob: Blob | null): Partial<Cutout> {
    return blob
      ? { cutoutState: "done", cutout: blob, cutoutUrl: URL.createObjectURL(blob) }
      : { cutoutState: "none" };
  }

  /** Results per image: the same one is never processed twice. */
  private removed = new WeakMap<Blob, Promise<Blob | null>>();

  private removeBackground(source: Blob): Promise<Blob | null> {
    let work = this.removed.get(source);
    if (!work) {
      work = this.background.remove(source);
      this.removed.set(source, work);
    }
    return work;
  }

  private startPhotoCutout(source: Blob) {
    const started: Cutout = { ...this.NO_CUTOUT, cutoutState: "working" };
    this.photo.set(started);
    this.photoCutout = this.removeBackground(source).then((blob) => {
      // Ignore the result if the user already moved on to another photo.
      if (this.photo() === started) this.photo.set({ ...started, ...this.toCutout(blob) });
    });
  }

  togglePhotoOriginal() {
    this.photo.update((p) => ({ ...p, useOriginal: !p.useOriginal }));
  }

  private settle(work: Promise<unknown> | undefined) {
    let timer: ReturnType<typeof setTimeout>;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.CUTOUT_SAVE_WAIT);
    });
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }

  // ---------------------------------------------------------------------------
  // Multi-select in the closet
  // ---------------------------------------------------------------------------
  selectionMode = signal<boolean>(false);
  selectedIds = signal<Set<string>>(new Set());
  bulkBusy = signal<boolean>(false);
  /** Screen-reader announcement after a bulk action. */
  bulkMessage = signal<{ key: string; count: number } | null>(null);

  /** Only garments that are visible with the current filters count as selected. */
  selectedItems = computed(() =>
    this.filteredClots().filter((g) => this.selectedIds().has(g.id))
  );
  allSelectedFavorite = computed(() =>
    this.selectedItems().length > 0 && this.selectedItems().every((g) => g.isFavorite)
  );
  allSelectedDirty = computed(() =>
    this.selectedItems().length > 0 && this.selectedItems().every((g) => g.isDirty)
  );
  allVisibleSelected = computed(() =>
    this.filteredClots().length > 0 &&
    this.selectedItems().length === this.filteredClots().length
  );

  enterSelection(firstId?: string) {
    this.selectionMode.set(true);
    this.selectedIds.set(new Set(firstId ? [firstId] : []));
    this.bulkMessage.set(null);
    if (this.modalActive() === "preview") this.modalActive.set(null);
  }

  exitSelection() {
    this.selectionMode.set(false);
    this.selectedIds.set(new Set());
  }

  toggleSelected(id: string) {
    this.selectedIds.update((current) => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  toggleSelectAll() {
    this.selectedIds.set(
      this.allVisibleSelected()
        ? new Set()
        : new Set(this.filteredClots().map((g) => g.id)),
    );
  }

  /**
   * Favorite / laundry for every selected garment. If all of them already
   * have the flag it is removed, otherwise it is added (same as Photos/Gmail).
   * Updates the UI first and rolls back if Supabase fails.
   */
  async bulkToggle(field: "isFavorite" | "isDirty") {
    const items = this.selectedItems();
    if (items.length === 0 || this.bulkBusy()) return;
    const value = field === "isFavorite"
      ? !this.allSelectedFavorite()
      : !this.allSelectedDirty();
    const ids = new Set(items.map((g) => g.id));
    const before = this.savedGarment();
    this.bulkBusy.set(true);
    this.savedGarment.update((list) =>
      list.map((g) => (ids.has(g.id) ? { ...g, [field]: value } : g))
    );
    try {
      await this.garmentRep.updateMany(
        [...ids],
        field === "isFavorite" ? { is_favorite: value } : { is_dirty: value },
      );
      const key = field === "isFavorite"
        ? (value ? "BULK.DONE_FAVORITE" : "BULK.DONE_UNFAVORITE")
        : (value ? "BULK.DONE_LAUNDRY" : "BULK.DONE_CLEAN");
      this.bulkMessage.set({ key, count: ids.size });
    } catch (err) {
      console.log(err);
      this.savedGarment.set(before);
      this.bulkMessage.set({ key: "BULK.ERROR", count: ids.size });
    } finally {
      this.bulkBusy.set(false);
    }
  }

  /**
   * Where a garment's image lives in the bucket: the stored `bucket_path`
   * first, otherwise derived from its signed URL (older data).
   */
  private storagePathOf(g: { bucketPath?: string; imageUrl: string }): string | null {
    return g.bucketPath ?? this.imagePath(g.imageUrl);
  }

  /** Storage path of a garment image, from its signed URL. */
  private imagePath(imageUrl: string): string | null {
    const userId = this.authService.currentUser()?.id;
    if (!userId || imageUrl.startsWith("blob:")) return null;
    try {
      const part = new URL(imageUrl).pathname.split(`${userId}/`)[1];
      return part ? `${userId}/${decodeURIComponent(part)}` : null;
    } catch {
      return null;
    }
  }

  async bulkDelete() {
    const items = this.selectedItems();
    if (items.length === 0 || this.bulkBusy()) return;
    const ids = new Set(items.map((g) => g.id));
    const paths = items
      .map((g) => this.storagePathOf(g))
      .filter((p): p is string => p !== null);
    const before = this.savedGarment();
    this.bulkBusy.set(true);
    this.savedGarment.update((list) => list.filter((g) => !ids.has(g.id)));
    try {
      await this.garmentRep.removeMany([...ids], paths);
      this.bulkMessage.set({ key: "BULK.DONE_DELETE", count: ids.size });
      this.exitSelection();
    } catch (err) {
      console.log(err);
      this.savedGarment.set(before);
      this.bulkMessage.set({ key: "BULK.ERROR", count: ids.size });
    } finally {
      this.bulkBusy.set(false);
    }
  }

  async deleteGarment(id: string, imageUrl: string) {
    const garment = this.savedGarment().find((g) => g.id === id);
    const path = this.storagePathOf(garment ?? { imageUrl });
    await this.garmentRep.removeClots(id, path ? [path] : []);
    this.savedGarment.update((garments) =>
      garments.filter((garment) => garment.id !== id)
    );
  }

  resetUploader() {
    this.aiAnswer.set({} as AiAnswer);
    this.clothAdded.set(false);
    this.saveError.set(false);
    this.base64Image.set("");
    this.compressedBlob = null;
    this.photo.set(this.NO_CUTOUT);
    this.imageName = "";
    this.isLoading.set(false);
  }

  suggestedCloths = computed(() => {
    let outfit = {} as ClothingItem[];
    if (
      typeof this.outfitMakerResponse().outfitItemIds?.length !== "undefined"
    ) {
      outfit = this.savedGarment().filter((ele) => {
        return this.outfitMakerResponse().outfitItemIds!.includes(ele.id);
      });
    }
    return outfit;
  });

  async outitMaker(
    tags: string[],
    style: StylesList,
    tempt: string,
    notesInput: string,
  ) {
    this.paramsSelected = {
      tags: tags,
      style: style,
      tempt: tempt,
      notesInput: notesInput,
    };
    this.isLoading.set(true);
    try {
      const { data, error } = await this.supabase.client.functions.invoke(
        "outfit-maker",
        {
          body: {
            clothes: this.savedGarment().filter((clt) => clt.isDirty == false),
            tags: tags,
            style: style,
            tempt: tempt,
            notesInput: notesInput,
            language: this.translate.currentLang() || "es",
          },
        },
      );
      this.outfitMakerResponse.set(
        JSON.parse(data.response.choices[0].message.content),
      );
    } catch (error) {
      console.log(error);
    } finally {
      this.isLoading.set(false);
    }
    return this.outfitMakerResponse();
  }

  // ---------------------------------------------------------------------------
  // Multi-photo upload
  //
  // Groq limits for the vision model (qwen/qwen3.8-27b), December 2026:
  //   free       10 RPM ·  100 RPD ·   8K TPM · 200K TPD
  //   Developer  1K RPM · 500K RPD · 250K TPM
  // A measured call costs ~2.8K tokens (2.7K for image + prompt, the rest for
  // the answer). Groq refills its token budget continuously, so the queue
  // models it as a token bucket: every photo the budget allows goes out at
  // once and the next one waits only for the tokens it still needs. On the
  // paid plan all the photos are analyzed at the same time. The plan is not
  // configured anywhere: it is learned from the limits Groq reports, and
  // remembered so the next batch starts at full speed. The per-photo cost is
  // learned from the real `usage`, and a 429 is honoured using the exact wait
  // time Groq reports.
  // ---------------------------------------------------------------------------
  readonly BATCH_MAX = 6;
  private readonly FREE_TOKENS_PER_MINUTE = 8000;
  private readonly PLAN_KEY = "ai-tokens-per-minute";
  /** Free-tier default; replaced by the real limit Groq reports. */
  private tokensPerMinute = signal<number>(this.rememberedPlan());
  /** Room for a whole batch at once: no pauses and no free-plan notice. */
  fastPlan = computed(() => this.tokensPerMinute() >= 30_000);
  private readonly FREE_REQUEST_GAP = 2000; // softens bursts on the free plan
  private readonly MAX_RATE_LIMIT_WAIT = 90_000;
  /** Tokens expected per photo, updated from real usage. */
  private tokensPerImage = 3000;
  /** Token bucket: tokens available at `bucketAt`. */
  private bucketTokens = this.tokensPerMinute();
  private bucketAt = Date.now();
  private lastRequestAt = 0;
  private batchRunning = false;
  /** Photos being analyzed right now. */
  private inFlight = new Set<string>();
  private ticker: ReturnType<typeof setInterval> | null = null;

  private rememberedPlan(): number {
    try {
      return Number(localStorage.getItem(this.PLAN_KEY)) || this.FREE_TOKENS_PER_MINUTE;
    } catch {
      return this.FREE_TOKENS_PER_MINUTE;
    }
  }

  batch = signal<BatchEntry[]>([]);
  /** How many photos were left out because the batch was full. */
  batchSkipped = signal<number>(0);
  /** Clock used to render countdowns while an entry waits for quota. */
  now = signal<number>(Date.now());

  batchCounts = computed(() => {
    const counts: Record<BatchStatus, number> = {
      queued: 0, waiting: 0, analyzing: 0, ready: 0,
      rejected: 0, error: 0, saving: 0, saved: 0,
    };
    for (const e of this.batch()) counts[e.status]++;
    return counts;
  });

  /** Photos in the batch; one photo can hold several garments. */
  batchPhotos = computed(() => new Set(this.batch().map((e) => e.photoKey)).size);

  /** Entries still going through the AI. */
  batchPending = computed(() => {
    const c = this.batchCounts();
    return c.queued + c.waiting + c.analyzing;
  });

  /** True when reopening the uploader should show the batch instead of resetting it. */
  batchHasWork = computed(() => {
    const c = this.batchCounts();
    return this.batchPending() + c.ready + c.saving > 0;
  });

  async onFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = "";
    await this.processFiles(files);
  }

  /** Entry point for the picker and drag & drop with one or many files. */
  async processFiles(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return;
    // A single photo keeps the original one-by-one review flow.
    if (images.length === 1 && this.batch().length === 0) {
      await this.processFile(images[0]);
      return;
    }
    const room = Math.max(0, this.BATCH_MAX - this.batchPhotos());
    const accepted = images.slice(0, room);
    this.batchSkipped.set(images.length - accepted.length);
    const entries = accepted.map((file) => this.newEntry(file));
    this.batch.update((list) => [...list, ...entries]);
    this.runBatch();
  }

  private newEntry(file: File): BatchEntry {
    const key = crypto.randomUUID();
    return {
      key,
      photoKey: key,
      file,
      fileName: file.name,
      previewUrl: URL.createObjectURL(file),
      blob: null,
      split: false,
      cropped: false,
      otherBlob: null,
      status: "queued",
      item: null,
      reason: null,
      errorKey: null,
      retryAt: null,
      ...this.NO_CUTOUT,
      cutoutState: "working",
    };
  }

  /**
   * One ready entry per garment found in a photo, each with its own crop and
   * background removal. They get new keys so the cutout of the whole photo,
   * maybe still in progress, never lands on one of them.
   */
  private async splitPhoto(photo: BatchEntry, whole: Blob, found: DetectedGarment[]): Promise<BatchEntry[]> {
    // Cut from the original file: it is sharper than the compressed copy.
    const crops = await cropGarments(photo.file, found.map((g) => g.box))
      .catch((err) => {
        console.error("Could not crop garments", err);
        return found.map(() => null);
      });
    return found.map(({ item }, i) => {
      const crop = crops[i];
      const blob = crop ?? whole;
      const previewUrl = URL.createObjectURL(blob);
      return {
        ...photo,
        ...this.NO_CUTOUT,
        cutoutState: "working",
        key: crypto.randomUUID(),
        previewUrl,
        blob,
        split: true,
        cropped: crop !== null,
        otherBlob: crop ? whole : null,
        status: "ready",
        item: this.newItem(item, previewUrl),
        retryAt: null,
      };
    });
  }

  private newItem(item: ClothingItem, imageUrl: string): ClothingItem {
    return { ...item, id: crypto.randomUUID(), imageUrl, isFavorite: false, isDirty: false };
  }

  /** Switches a separated garment between its crop and the whole photo. */
  toggleCrop(key: string) {
    const e = this.entry(key);
    if (!e?.otherBlob || e.status !== "ready") return;
    this.release(e);
    this.patchEntry(key, {
      blob: e.otherBlob,
      otherBlob: e.blob,
      cropped: !e.cropped,
      previewUrl: URL.createObjectURL(e.otherBlob),
      cutoutState: "working",
      cutout: null,
      cutoutUrl: null,
    });
    this.cutOutEntry(this.entry(key)!);
  }

  private patchEntry(key: string, patch: Partial<BatchEntry>) {
    this.batch.update((list) =>
      list.map((e) => (e.key === key ? { ...e, ...patch } : e))
    );
  }

  private entry(key: string) {
    return this.batch().find((e) => e.key === key);
  }

  /** Pending waits per entry, so discarding a photo wakes the queue at once. */
  private wakeups = new Map<string, () => void>();

  private sleep(key: string, ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(done, Math.max(0, ms));
      const self = this;
      function done() {
        clearTimeout(timer);
        self.wakeups.delete(key);
        resolve();
      }
      this.wakeups.set(key, done);
    });
  }

  private wake(key: string) {
    this.wakeups.get(key)?.();
  }

  /** Compressed photo per entry, shared by the analysis and the cutout. */
  private prepared = new Map<string, Promise<Blob>>();
  /** Cutout in progress (or finished) per entry. */
  private cutouts = new Map<string, Promise<Blob | null>>();

  private prepare(e: BatchEntry): Promise<Blob> {
    let blob = this.prepared.get(e.key);
    if (!blob) {
      blob = e.blob ? Promise.resolve(e.blob) : this.imageCompressor(e.file);
      this.prepared.set(e.key, blob);
      // Unreadable photo: let "analyze again" try from scratch.
      blob.catch(() => this.prepared.delete(e.key));
    }
    return blob;
  }

  /** Cuts out a batch photo; also reattaches one restored with "undo". */
  private async cutOutEntry(e: BatchEntry) {
    let work = this.cutouts.get(e.key);
    if (!work) {
      work = this.prepare(e).then((blob) => this.removeBackground(blob), () => null);
      this.cutouts.set(e.key, work);
    }
    const blob = await work;
    // toggleCrop() may have started another one meanwhile.
    if (this.cutouts.get(e.key) === work && this.entry(e.key)?.cutoutState === "working") {
      this.patchEntry(e.key, this.toCutout(blob));
    }
  }

  /** The image that is shown and saved for a batch photo. */
  photoUrl(e: BatchEntry): string {
    return e.cutoutUrl && !e.useOriginal ? e.cutoutUrl : e.previewUrl;
  }

  toggleOriginal(key: string) {
    const e = this.entry(key);
    if (e?.status === "ready") this.patchEntry(key, { useOriginal: !e.useOriginal });
  }

  /** Forgets a photo; a saved one keeps the image shown in the closet. */
  private release(e: BatchEntry) {
    this.prepared.delete(e.key);
    this.cutouts.delete(e.key);
    const keep = e.status === "saved" ? this.photoUrl(e) : null;
    for (const url of [e.previewUrl, e.cutoutUrl]) {
      if (url && url !== keep) URL.revokeObjectURL(url);
    }
  }

  /** Sends each queued photo as soon as the budget allows, without waiting
      for the previous answers. */
  private async runBatch() {
    for (const e of this.batch()) {
      if (e.cutoutState === "working") this.cutOutEntry(e);
    }
    if (this.batchRunning) return;
    this.batchRunning = true;
    this.ticker ??= setInterval(() => this.now.set(Date.now()), 1000);
    try {
      let next: BatchEntry | undefined;
      while ((next = this.batch().find((e) => e.status === "queued"))) {
        const { key } = next;
        if (!(await this.reserveBudget(key))) continue; // discarded while waiting
        this.inFlight.add(key);
        this.analyzeEntry(key).finally(() => {
          this.inFlight.delete(key);
          this.stopTicker();
        });
      }
    } finally {
      this.batchRunning = false;
      this.stopTicker();
    }
  }

  private stopTicker() {
    if (!this.ticker || this.batchPending() > 0) return;
    clearInterval(this.ticker);
    this.ticker = null;
  }

  /** Refills the bucket for the time elapsed and returns the current level. */
  private refillBucket(): number {
    const t = Date.now();
    const limit = this.tokensPerMinute();
    this.bucketTokens = Math.min(
      limit,
      this.bucketTokens + (t - this.bucketAt) * (limit / 60_000),
    );
    this.bucketAt = t;
    return this.bucketTokens;
  }

  /**
   * Waits only as long as the bucket needs to refill for one more photo, then
   * takes those tokens and marks the photo as being analyzed.
   */
  private async reserveBudget(key: string): Promise<boolean> {
    while (this.entry(key)) {
      const available = this.refillBucket();
      const rate = this.tokensPerMinute() / 60_000; // tokens per ms
      const gap = this.fastPlan() ? 0 : this.FREE_REQUEST_GAP;
      const tokenWait = Math.max(0, (this.tokensPerImage - available) / rate);
      const gapWait = Math.max(0, this.lastRequestAt + gap - Date.now());
      const wait = Math.ceil(Math.max(tokenWait, gapWait));
      if (wait <= 0) {
        this.lastRequestAt = Date.now();
        this.chargeBucket(this.tokensPerImage);
        this.patchEntry(key, { status: "analyzing", retryAt: null });
        return true;
      }
      // Only show "waiting" for pauses the user would notice.
      if (wait > 1500) {
        this.patchEntry(key, { status: "waiting", retryAt: Date.now() + wait });
      }
      await this.sleep(key, wait);
    }
    return false; // discarded while waiting
  }

  /**
   * Aligns the bucket with the limits Groq reports for this account
   * (forwarded by the ai-caller edge function), so pacing follows the real
   * plan instead of the free-tier defaults.
   */
  private syncRateLimit(rl: { limitTokens?: number | null; remainingTokens?: number | null } | undefined) {
    if (!rl) return;
    const limit = rl.limitTokens;
    if (limit && limit > 0 && limit !== this.tokensPerMinute()) {
      const wasFast = this.fastPlan();
      this.tokensPerMinute.set(limit);
      try {
        localStorage.setItem(this.PLAN_KEY, String(limit));
      } catch { /* storage blocked: it is learned again next time */ }
      // Photos paused with the free-plan pace can go out right now.
      if (!wasFast && this.fastPlan()) this.wakeQueue();
    }
    if (typeof rl.remainingTokens === "number" && rl.remainingTokens >= 0) {
      // Groq may not have counted the other photos still in flight.
      const others = Math.max(0, this.inFlight.size - 1) * this.tokensPerImage;
      this.bucketTokens = Math.min(rl.remainingTokens, this.tokensPerMinute()) - others;
      this.bucketAt = Date.now();
    }
  }

  /** Wakes the photo waiting for budget, not the ones honouring a 429. */
  private wakeQueue() {
    for (const key of [...this.wakeups.keys()]) {
      if (!this.inFlight.has(key)) this.wake(key);
    }
  }

  /** Charges the bucket with what a call really cost. */
  private chargeBucket(tokens: number) {
    this.refillBucket();
    this.bucketTokens -= tokens;
  }

  /** Parses Groq's "Please try again in 1m2.5s" into milliseconds. */
  private parseRetryAfter(message: string | undefined): number | null {
    const m = message?.match(/try again in ([\d.hms]+)/i);
    if (!m) return null;
    const unitMs: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 };
    let total = 0;
    for (const [, value, unit] of m[1].matchAll(/([\d.]+)(ms|h|m|s)/g)) {
      total += parseFloat(value) * unitMs[unit];
    }
    return total > 0 ? Math.ceil(total) : null;
  }

  private async analyzeEntry(key: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      // The queue already reserved the budget of the first attempt.
      if (attempt > 0 && !(await this.reserveBudget(key))) return;
      const current = this.entry(key);
      if (!current) return;
      try {
        const blob = await this.prepare(current);
        if (!current.blob && this.entry(key)) {
          URL.revokeObjectURL(current.previewUrl);
          this.patchEntry(key, { blob, previewUrl: URL.createObjectURL(blob) });
        }
        const dataUrl = await toSquareDataUrl(blob);
        const reserved = this.tokensPerImage;
        const { data, error } = await this.supabase.client.functions.invoke(
          "ai-caller",
          {
            body: {
              image: dataUrl.split("base64")[1],
              language: this.translate.currentLang() || "es",
            },
          },
        );
        if (error) throw error;
        if (!this.entry(key)) return;

        const usage = data?.aiAnswer?.usage?.total_tokens;
        if (typeof usage === "number" && usage > 0) {
          // Settle the estimate against the real cost and learn from it.
          this.chargeBucket(usage - reserved);
          this.tokensPerImage = Math.round(this.tokensPerImage * 0.5 + usage * 0.5);
        }
        this.syncRateLimit(data?.rateLimit);

        const groqError = data?.aiAnswer?.error;
        if (groqError) {
          const wait = this.parseRetryAfter(groqError.message);
          const limited = groqError.code === "rate_limit_exceeded";
          if (limited) {
            // Trust Groq's clock: after `wait` there is room for one photo.
            this.bucketTokens = this.tokensPerImage;
            this.bucketAt = Date.now() + (wait ?? 0);
          }
          if (limited && wait !== null && wait <= this.MAX_RATE_LIMIT_WAIT) {
            const retryAt = Date.now() + wait + 300;
            this.patchEntry(key, { status: "waiting", retryAt });
            await this.sleep(key, retryAt - Date.now());
            if (!this.entry(key)) return;
            continue;
          }
          this.patchEntry(key, {
            status: "error",
            errorKey: limited
              ? "MODAL_UPLOAD.BATCH.ERROR_DAILY_LIMIT"
              : "MODAL_UPLOAD.BATCH.ERROR_ANALYSIS",
          });
          return;
        }

        const answer: AiAnswer = JSON.parse(
          data.aiAnswer.choices[0].message.content,
        );
        const found = garmentsIn(answer);
        const photo = this.entry(key)!;
        if (found.length > 1) {
          const parts = await this.splitPhoto(photo, blob, found);
          if (!this.entry(key)) {
            // Discarded while cropping.
            parts.forEach((p) => URL.revokeObjectURL(p.previewUrl));
            return;
          }
          this.batch.update((list) => list.flatMap((e) => (e.key === key ? parts : [e])));
          this.release(photo);
          parts.forEach((p) => this.cutOutEntry(p));
        } else if (found.length === 1) {
          this.patchEntry(key, {
            status: "ready",
            item: this.newItem(found[0].item, photo.previewUrl),
          });
        } else {
          this.patchEntry(key, { status: "rejected", reason: answer.reason });
        }
        return;
      } catch (err) {
        console.log(err);
        this.patchEntry(key, {
          status: "error",
          errorKey: "MODAL_UPLOAD.BATCH.ERROR_ANALYSIS",
        });
        return;
      }
    }
    this.patchEntry(key, {
      status: "error",
      errorKey: "MODAL_UPLOAD.BATCH.ERROR_RATE_LIMIT",
    });
  }

  retryBatchEntry(key: string) {
    this.patchEntry(key, { status: "queued", errorKey: null, reason: null });
    this.runBatch();
  }

  /** Last discarded photo, restorable for a few seconds. */
  lastDiscarded = signal<{ entry: BatchEntry; index: number } | null>(null);
  private undoTimer: ReturnType<typeof setTimeout> | null = null;
  readonly UNDO_MS = 6000;

  discardBatchEntry(key: string) {
    const index = this.batch().findIndex((x) => x.key === key);
    const e = this.batch()[index];
    if (!e || e.status === "saving") return;
    this.finalizeDiscard(); // only one undo at a time
    this.batch.update((list) => list.filter((x) => x.key !== key));
    this.wake(key);
    this.lastDiscarded.set({ entry: e, index });
    this.undoTimer = setTimeout(() => this.finalizeDiscard(), this.UNDO_MS);
  }

  /** Puts the last discarded photo back where it was. */
  undoDiscard() {
    const last = this.lastDiscarded();
    if (!last) return;
    if (this.undoTimer) clearTimeout(this.undoTimer);
    this.undoTimer = null;
    this.lastDiscarded.set(null);
    // A photo pulled out mid-analysis goes back to the queue.
    // unless its analysis is still running, which will finish on its own.
    const unfinished = ["queued", "waiting", "analyzing"].includes(last.entry.status);
    const running = this.inFlight.has(last.entry.key);
    const entry: BatchEntry = unfinished
      ? { ...last.entry, status: running ? "analyzing" : "queued", retryAt: null }
      : last.entry;
    this.batch.update((list) => {
      const next = [...list];
      next.splice(Math.min(last.index, next.length), 0, entry);
      return next;
    });
    this.runBatch();
  }

  /** The undo window closed: free the preview image. */
  private finalizeDiscard() {
    if (this.undoTimer) clearTimeout(this.undoTimer);
    this.undoTimer = null;
    const last = this.lastDiscarded();
    if (last) this.release(last.entry);
    this.lastDiscarded.set(null);
  }

  updateBatchItem(key: string, item: ClothingItem) {
    this.patchEntry(key, { item: { ...item } });
  }

  /** Saves every reviewed garment, one at a time. */
  async saveBatch() {
    const ready = this.batch().filter((e) => e.status === "ready" && e.item);
    for (const e of ready) {
      this.patchEntry(e.key, { status: "saving" });
      try {
        if (this.entry(e.key)?.cutoutState === "working") {
          await this.settle(this.cutouts.get(e.key));
          // Past the wait the original is stored; a late cutout must not
          // replace the image on screen.
          if (this.entry(e.key)?.cutoutState === "working") {
            this.patchEntry(e.key, { cutoutState: "none" });
          }
        }
        const photo = this.entry(e.key) ?? e;
        const useCutout = photo.cutout !== null && !photo.useOriginal;
        const bucketPath = await this.garmentRep.insertClots(
          e.item!,
          this.authService.currentUser()?.id,
          useCutout ? photo.cutout : photo.blob,
          e.fileName,
        );
        const imageUrl = this.photoUrl(photo);
        this.savedGarment.update((list) => [...list, { ...e.item!, imageUrl, bucketPath }]);
        this.patchEntry(e.key, { status: "saved", errorKey: null });
      } catch (err) {
        console.error("Could not save garment", err);
        // Keep the analysis: retrying a failed save must not spend another
        // AI call. The entry stays "ready", flagged, so «Guardar» retries it.
        this.patchEntry(e.key, {
          status: "ready",
          errorKey: "MODAL_UPLOAD.BATCH.ERROR_SAVE",
        });
      }
    }
  }

  /** Clears the batch. Saved garments keep their preview URL (shown in the closet). */
  resetBatch() {
    this.finalizeDiscard();
    for (const e of this.batch()) this.release(e);
    this.batch.set([]);
    this.batchSkipped.set(0);
    for (const wake of [...this.wakeups.values()]) wake();
  }

  async onFileSelected(event: Event): Promise<AiAnswer> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Allow picking the same file again after a retry.
    input.value = "";
    if (!file) return this.aiAnswer();
    return this.processFile(file);
  }

  /** Entry point for both the file picker and drag & drop. */
  async processFile(file: File): Promise<AiAnswer> {
    if (!file.type.startsWith("image/")) return this.aiAnswer();
    this.isLoading.set(true);
    if (file) {
      const reader = new FileReader();
      let imageCompressed: Blob;
      try {
        imageCompressed = await this.imageCompressor(file);
      } catch (err) {
        // e.g. HEIC on Windows: show the error screen instead of spinning forever.
        console.error(err);
        this.showUploadError("MODAL_UPLOAD.READ_ERROR");
        return this.aiAnswer();
      }
      this.startPhotoCutout(imageCompressed);
      reader.onload = async () => {
       try {
        this.base64Image.set(reader.result as string);
        const { data, error } = await this.supabase.client.functions.invoke(
          "ai-caller",
          { body: {
             image: (await toSquareDataUrl(imageCompressed)).split("base64")[1],
             language: this.translate.currentLang(),
            } },
        );
        if (error) throw error;
        this.syncRateLimit(data?.rateLimit);
        const answer: AiAnswer = JSON.parse(data.aiAnswer.choices[0].message.content);
        const found = garmentsIn(answer);
        if (found.length > 1) {
          // Several garments in one photo: review them on the batch screen.
          const photo = this.newEntry(file);
          const parts = await this.splitPhoto(photo, imageCompressed, found);
          URL.revokeObjectURL(photo.previewUrl);
          this.batch.update((list) => [...list, ...parts]);
          parts.forEach((p) => this.cutOutEntry(p));
          this.resetUploader();
          return this.aiAnswer();
        }
        this.isLoading.set(false);
        this.aiAnswer.set({
          isGarment: found.length === 1,
          item: found.length === 1
            ? this.newItem(found[0].item, URL.createObjectURL(imageCompressed))
            : null,
          reason: answer.reason ?? this.translate.instant("MODAL_UPLOAD.ANALYSIS_ERROR"),
        });
        if (this.aiAnswer().isGarment) {
          this.compressedBlob = imageCompressed;
          this.imageName = file.name;
          return this.aiAnswer().item;
        } else {
          return this.aiAnswer();
        }
       } catch (err) {
        console.error(err);
        this.showUploadError("MODAL_UPLOAD.ANALYSIS_ERROR");
        return this.aiAnswer();
       }
      };
      reader.onerror = () => this.showUploadError("MODAL_UPLOAD.READ_ERROR");
      reader.readAsDataURL(imageCompressed);
    }
    return this.aiAnswer();
  }

  /** Reuses the "not a garment" screen to show why the photo failed. */
  private showUploadError(key: string) {
    this.isLoading.set(false);
    this.aiAnswer.set({ isGarment: false, reason: this.translate.instant(key) } as AiAnswer);
  }

  async imageCompressor(file: File): Promise<Blob> {
    const temporalUrl = URL.createObjectURL(file);
    const image = new Image();
    return new Promise<Blob>((resolve, reject) => {
      image.onload = () => {
        let biggestSide: number = 1024;
        if (image.width > image.height) {
          image.height = image.height * (biggestSide / image.width);
          image.width = biggestSide;
        } else {
          image.width = image.width * (biggestSide / image.height);
          image.height = biggestSide;
        }
        let canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          // JPEG has no transparency: without this, cut-out PNGs turn black.
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx?.drawImage(
          image,
          0,
          0,
          image.width,
          image.height,
        );
        canvas.toBlob(
          (blob) => {
            resolve(blob as Blob);
          },
          "image/jpeg",
          0.7,
        );
      };
      image.onerror = () => {
        URL.revokeObjectURL(temporalUrl);
        reject(new Error("This browser can't read the image"));
      };
      image.src = temporalUrl;
    });
  }
}
