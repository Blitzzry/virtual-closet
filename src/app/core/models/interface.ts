export type ClothingCategory = 'tops' | 'bottoms' | 'dresses' | 'outerwear' | 'shoes' | 'accessories';

export type StylesList = "Casual" | "Old Money" | "Streetwear" | "Formal" | "Coquette" | "Y2K" | "Minimalist" | "Gothic" | "Athletic" | "Boho" | "Preppy" | "Grunge" | "Elegant" | "Vintage" | "Business Casual";

export interface ClothingItem {
  id: string;
  name: string;
  category: ClothingCategory;
  colors: string[];
  tags: string[];
  brand: string;
  material: string;
  notes: string;
  isFavorite: boolean;
  imageUrl: string;
  isDirty: boolean;
  /** Exact path of the image in the `images` bucket (garment.bucket_path). */
  bucketPath?: string;
}

export interface AiAnswer {
  "isGarment": boolean,
  "item": ClothingItem | null,
  "reason": string | null,
}

export interface OutfitMakerInterface {
  "success": boolean,
  "outfitItemIds": string[] | null,
  "reason": string | null,
  "error": string | null,
}

export interface GarmentRow {
  id: string;
  name: string;
  category: ClothingCategory;
  colors: string[];
  tags: string[];
  brand: string;
  material: string;
  notes: string;
  is_favorite: boolean;
  imageUrl: string;
  created_at: string;
  is_dirty: boolean;
  bucket_path?: string;
}

/** Lifecycle of one photo inside a multi-photo upload. */
export type BatchStatus =
  | 'queued'     // waiting its turn
  | 'waiting'    // paused to respect the AI's free-tier rate limit
  | 'analyzing'  // request in flight
  | 'ready'      // garment detected, can be reviewed and saved
  | 'rejected'   // the AI says it is not a garment
  | 'error'      // analysis or saving failed
  | 'saving'
  | 'saved';

/** Background removal of one photo. */
export interface Cutout {
  /** 'none': no reliable cutout, the original photo is used. */
  cutoutState: 'working' | 'done' | 'none';
  cutout: Blob | null;
  cutoutUrl: string | null;
  /** The user prefers the photo with its background. */
  useOriginal: boolean;
}

export interface BatchEntry extends Cutout {
  key: string;
  file: File;
  fileName: string;
  previewUrl: string;
  blob: Blob | null;
  status: BatchStatus;
  item: ClothingItem | null;
  /** AI explanation when the photo is not a garment. */
  reason: string | null;
  /** Translation key describing an error. */
  errorKey: string | null;
  /** Epoch ms when a paused entry will try again. */
  retryAt: number | null;
}
