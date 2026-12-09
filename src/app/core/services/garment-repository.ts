import { Injectable } from "@angular/core";
import { SupabaseService } from "./supabase.service";
import { ClothingItem, GarmentRow } from "../models/interface";
import { AuthService } from "./auht.service";

@Injectable({
    providedIn: "root",
})
export class GarmentRepository {
    constructor(
        private supaService: SupabaseService,
        private authService: AuthService,
    ) {
    }
    path: string = "";

    private fromRow(clot: Omit<GarmentRow, 'created_at'>): ClothingItem {
        return {
            id: clot.id,
            name: clot.name,
            category: clot.category,
            colors: clot.colors,
            tags: clot.tags,
            brand: clot.brand,
            material: clot.material,
            notes: clot.notes,
            isFavorite: clot.is_favorite,
            imageUrl: clot.imageUrl,
            isDirty: clot.is_dirty,
            bucketPath: clot.bucket_path,
        };
    }

    async getAllClots(): Promise<ClothingItem[]> {
        let arrayBuckets: string[] = [];
        let clotsWithImgs: GarmentRow[] = [];
        const { data, error } = await this.supaService.client
            .from("garment")
            .select("*")
            .order("created_at", { ascending: true })
            .order("id", { ascending: true });
        if (error) throw error;
        if (data) {
            data.forEach((clot) => arrayBuckets.push(clot.bucket_path));
            const { data: urlData } = await this.supaService.client
                .storage
                .from("images")
                .createSignedUrls(arrayBuckets, 3600);
            clotsWithImgs = data.map((clot, ind) => {
                const currentUrlObj = (urlData as any[])?.[ind];
                return {
                    ...clot,
                    imageUrl: currentUrlObj?.signedUrl ?? "",
                };
            });
        }
        return clotsWithImgs.map((clot: GarmentRow) => this.fromRow(clot));
    }
    async insertClots(
        item: ClothingItem,
        userId: string | undefined,
        blob: Blob | null,
        imageName: string,
    ): Promise<string> {
        const path = await this.upldImagInBucket(blob, imageName);
        const { error } = await this.supaService.client
            .from("garment")
            .insert({
                id: item.id,
                user_id: userId,
                name: item.name,
                category: item.category,
                colors: item.colors,
                tags: item.tags,
                brand: item.brand,
                material: item.material,
                notes: item.notes,
                is_favorite: item.isFavorite,
                bucket_path: path,
                is_dirty: item.isDirty
            });
        if (error) {
            // Don't leave an orphan image behind when the row is rejected.
            await this.delImagFromBucket([path]).catch(() => {});
            throw error;
        }
        return path;
    }

    async updateGarment(id: string, clot: Partial<ClothingItem>) {
        const { error } = await this.supaService.client
            .from("garment")
            .update({
                name: clot.name,
                category: clot.category,
                brand: clot.brand,
                material: clot.material,
                notes: clot.notes,
                is_favorite: clot.isFavorite,
                is_dirty: clot.isDirty,
            })
            .eq('id', id);
        if (error) throw error;
    }

    /** Same change for many garments in a single request. */
    async updateMany(ids: string[], patch: { is_favorite?: boolean; is_dirty?: boolean }) {
        const { error } = await this.supaService.client
            .from("garment")
            .update(patch)
            .in("id", ids);
        if (error) throw error;
    }

    /** Deletes many rows, then their images, in two requests. */
    async removeMany(ids: string[], paths: string[]) {
        const { error } = await this.supaService.client
            .from("garment")
            .delete()
            .in("id", ids);
        if (error) throw error;
        if (paths.length) await this.delImagFromBucket(paths);
    }

    async removeClots(id: string, path: string[]) {
        const { error } = await this.supaService.client
            .from("garment")
            .delete()
            .eq("id", id);
        if (error) throw error;
        if (path.length) await this.delImagFromBucket(path);
    }

    async delImagFromBucket(path: string[]) {
        const { error } = await this.supaService.client
            .storage
            .from("images")
            .remove(path);
        if (error) throw error;
    }

    /**
     * Storage only accepts plain ASCII keys, so the original file name is
     * never used: names like "🦢♡🎀.jfif" or "Women’s Tee.jpg" were rejected
     * with "Invalid key". `imageName` only supplies a safe extension.
     */
    async upldImagInBucket(
        blob: Blob | null,
        imageName: string,
    ): Promise<string> {
        const userId = this.authService.currentUser()?.id;
        if (!userId) throw new Error("Not signed in");
        if (!blob) throw new Error("No image to upload");
        this.path = `${userId}/${Date.now()}-${crypto.randomUUID()}.${this.extensionOf(blob, imageName)}`;
        const { error } = await this.supaService.client
            .storage
            .from("images")
            .upload(this.path, blob, { contentType: blob.type || "image/jpeg" });
        if (error) throw error;
        return this.path;
    }

    private extensionOf(blob: Blob, imageName: string): string {
        const fromType = blob.type.split("/")[1]?.replace("jpeg", "jpg");
        if (fromType && /^[a-z0-9]{2,5}$/.test(fromType)) return fromType;
        const fromName = imageName.split(".").pop()?.toLowerCase() ?? "";
        return /^[a-z0-9]{2,5}$/.test(fromName) ? fromName : "jpg";
    }
}
