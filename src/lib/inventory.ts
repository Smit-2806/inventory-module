import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Category = "boxes" | "food";
export const CATEGORIES: { value: Category; label: string }[] = [
  { value: "boxes", label: "Boxes" },
  { value: "food", label: "Food / Edible" },
];
export const UNITS = ["pcs", "kg", "g", "ltr", "box"] as const;

export type StockLocation = "upstairs" | "downstairs" | "swra";
export const STOCK_LOCATIONS: { value: StockLocation; label: string }[] = [
  { value: "upstairs", label: "Upstairs" },
  { value: "downstairs", label: "Downstairs" },
  { value: "swra", label: "Swra" },
];

const LOCATION_PREFIX_RE = /^\[Location:\s*(upstairs|downstairs|swra)\]\s*/i;

export function parseStockLocation(rawDescription: string): { location: StockLocation | ""; description: string } {
  const match = LOCATION_PREFIX_RE.exec(rawDescription);
  if (!match?.[1]) return { location: "", description: rawDescription };
  return {
    location: match[1].toLowerCase() as StockLocation,
    description: rawDescription.slice(match[0].length),
  };
}

export function formatDescriptionWithLocation(description: string, location: StockLocation | ""): string {
  const clean = parseStockLocation(description).description.trim();
  if (!location) return clean;
  const label = STOCK_LOCATIONS.find((l) => l.value === location)?.label ?? location;
  return clean ? `[Location: ${label}] ${clean}` : `[Location: ${label}]`;
}

export function getStockLocationLabel(location: StockLocation | ""): string {
  if (!location) return "";
  return STOCK_LOCATIONS.find((l) => l.value === location)?.label ?? location;
}

export type InventoryItem = {
  id: string;
  category: Category;
  name: string;
  description: string;
  location: StockLocation | "";
  quantity: number;
  unit: string;
  image_path: string | null;
  image_src: string | null;
  created_at: string;
};

export type InventoryRow = {
  item: InventoryItem;
  sr: number;
};

export type InventorySort = "sr" | "qty_asc" | "qty_desc";

export type LocationFilter = "all" | "empty" | StockLocation;

export type InventoryFilterOptions = {
  exactQty?: number | null;
  sortBy?: InventorySort;
  location?: LocationFilter;
};

export function filterInventoryRows(
  items: InventoryItem[],
  search: string,
  options: InventoryFilterOptions = {},
): InventoryRow[] {
  const q = search.trim().toLowerCase();
  const isNumericQuery = q !== "" && /^\d+$/.test(q);
  const { exactQty, sortBy = "sr", location = "all" } = options;
  const hasExactQty = typeof exactQty === "number" && !Number.isNaN(exactQty);

  const rows = items
    .map((item, i) => ({ item, sr: i + 1 }))
    .filter(({ item, sr }) => {
      if (hasExactQty && item.quantity !== exactQty) return false;
      if (location === "empty" && item.location !== "") return false;
      if (location !== "all" && location !== "empty" && item.location !== location) return false;
      if (!q) return true;
      return (
        (isNumericQuery && String(sr) === q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });

  if (sortBy === "qty_asc") {
    rows.sort((a, b) => a.item.quantity - b.item.quantity || a.sr - b.sr);
  } else if (sortBy === "qty_desc") {
    rows.sort((a, b) => b.item.quantity - a.item.quantity || a.sr - b.sr);
  } else if (isNumericQuery) {
    rows.sort((a, b) => (String(a.sr) === q ? -1 : String(b.sr) === q ? 1 : 0));
  }
  return rows;
}

export type ItemInput = {
  category: Category;
  name: string;
  description: string;
  location: StockLocation | "";
  quantity: number;
  unit: string;
  image_path: string | null;
};

export type SavePlacement = {
  targetSr: number;
  items: Pick<InventoryItem, "id" | "created_at">[];
};

const BUCKET = "inventory-images";

export const inventoryQuery = (category: Category) =>
  queryOptions({
    queryKey: ["inventory", category],
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 30,
    queryFn: async (): Promise<InventoryItem[]> => {
      const { data, error } = await supabase
        .from("inventory_items")
        .select("*")
        .eq("category", category)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (error) throw new Error(error.message);
      const paths = data.map((r) => r.image_url).filter((p): p is string => !!p);
      const urls = new Map<string, string>();
      if (paths.length) {
        const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 24);
        signed?.forEach((s) => {
          if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
        });
      }
      return data.map((r) => {
        const parsed = parseStockLocation(r.description);
        return {
          id: r.id,
          category: r.category as Category,
          name: r.name,
          description: parsed.description,
          location: parsed.location,
          quantity: Number(r.quantity),
          unit: r.unit,
          image_path: r.image_url,
          image_src: r.image_url ? (urls.get(r.image_url) ?? null) : null,
          created_at: r.created_at,
        };
      });
    },
  });

/**
 * Computes the `created_at` value for inserting or moving an item to `targetSr` (1-based),
 * plus any minimal timestamp bumps needed on following items if adjacent timestamps lack a gap.
 */
export function computeTimestampPlacement(
  existing: Pick<InventoryItem, "id" | "created_at">[],
  targetSr: number,
  editingId?: string,
): { targetCreatedAt: string; updates: { id: string; created_at: string }[] } {
  const others = editingId ? existing.filter((i) => i.id !== editingId) : existing;
  const first = others[0];
  const last = others[others.length - 1];
  if (!first || !last) {
    return { targetCreatedAt: new Date().toISOString(), updates: [] };
  }

  const targetIndex = Math.max(0, Math.min(others.length, Math.trunc(targetSr) - 1));

  if (targetIndex === 0) {
    const firstMs = Date.parse(first.created_at);
    return { targetCreatedAt: new Date(firstMs - 1000).toISOString(), updates: [] };
  }

  if (targetIndex === others.length) {
    const lastMs = Date.parse(last.created_at);
    return { targetCreatedAt: new Date(Math.max(Date.now(), lastMs + 1000)).toISOString(), updates: [] };
  }

  const prev = others[targetIndex - 1];
  const next = others[targetIndex];
  if (!prev || !next) {
    return { targetCreatedAt: new Date().toISOString(), updates: [] };
  }

  const prevMs = Date.parse(prev.created_at);
  const nextMs = Date.parse(next.created_at);

  if (nextMs - prevMs >= 2) {
    const midMs = Math.floor((prevMs + nextMs) / 2);
    return { targetCreatedAt: new Date(midMs).toISOString(), updates: [] };
  }

  // Adjacent rows are < 2ms apart: advance the colliding suffix by 1s steps to make room.
  const targetMs = prevMs + 1000;
  let cursor = targetMs;
  const updates: { id: string; created_at: string }[] = [];
  for (const row of others.slice(targetIndex)) {
    const ms = Date.parse(row.created_at);
    if (ms > cursor) break;
    cursor += 1000;
    updates.push({ id: row.id, created_at: new Date(cursor).toISOString() });
  }
  return { targetCreatedAt: new Date(targetMs).toISOString(), updates };
}

const UPLOAD_MAX_DIMENSION = 1280;
const UPLOAD_JPEG_QUALITY = 0.8;

/**
 * Compresses and resizes an image file using HTML canvas before uploading to Supabase Storage.
 * Falls back to the original file if canvas is unavailable or compression does not shrink the file.
 */
export async function compressImageForUpload(
  file: File,
  { maxDimension = UPLOAD_MAX_DIMENSION, quality = UPLOAD_JPEG_QUALITY } = {},
): Promise<{ body: Blob; contentType: string; ext: string }> {
  const fallbackExt = file.name.split(".").pop() ?? "jpg";
  const fallback = { body: file, contentType: file.type || "image/jpeg", ext: fallbackExt };

  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    return fallback;
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return fallback;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);

      let outputType = "image/webp";
      let outputExt = "webp";
      let compressed = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), outputType, quality),
      );
      if (!compressed) {
        outputType = "image/jpeg";
        outputExt = "jpg";
        compressed = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((blob) => resolve(blob), outputType, quality),
        );
      }
      if (!compressed || compressed.size >= file.size) {
        return fallback;
      }
      return { body: compressed, contentType: outputType, ext: outputExt };
    } finally {
      bitmap.close();
    }
  } catch {
    return fallback;
  }
}

export async function uploadImage(file: File): Promise<string> {
  const { body, contentType, ext } = await compressImageForUpload(file);
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, {
    contentType,
    cacheControl: "31536000",
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function saveItem(input: ItemInput, id?: string, placement?: SavePlacement) {
  let sortOrder: number | undefined;

  if (placement) {
    const items = placement.items;
    const currentIndex = id ? items.findIndex((i) => i.id === id) : -1;
    const oldSr = currentIndex !== -1 ? currentIndex + 1 : items.length + 1;
    const maxSr = id ? Math.max(1, items.length) : items.length + 1;
    const targetSr = Math.max(1, Math.min(maxSr, Math.trunc(placement.targetSr)));

    if (!id) {
      // Insert new item at targetSr and shift items at targetSr..end forward by 1.
      const toShift = items.slice(targetSr - 1).map((item, offset) => ({
        id: item.id,
        sort_order: targetSr + offset + 1,
      }));
      if (toShift.length) {
        await Promise.all(
          toShift.map(async (u) => {
            const { error } = await supabase
              .from("inventory_items")
              .update({ sort_order: u.sort_order } as never)
              .eq("id", u.id);
            if (error) throw new Error(error.message);
          }),
        );
      }
      sortOrder = targetSr;
    } else if (targetSr !== oldSr) {
      const updates: { id: string; sort_order: number }[] = [];
      if (targetSr < oldSr) {
        // Moving up (e.g. 90 -> 62): shift 62..89 forward to 63..90.
        for (let i = targetSr - 1; i < oldSr - 1; i++) {
          const row = items[i];
          if (row) updates.push({ id: row.id, sort_order: i + 2 });
        }
      } else {
        // Moving down (e.g. 62 -> 90): shift 63..90 back to 62..89.
        for (let i = oldSr; i < targetSr; i++) {
          const row = items[i];
          if (row) updates.push({ id: row.id, sort_order: i });
        }
      }
      if (updates.length) {
        await Promise.all(
          updates.map(async (u) => {
            const { error } = await supabase
              .from("inventory_items")
              .update({ sort_order: u.sort_order } as never)
              .eq("id", u.id);
            if (error) throw new Error(error.message);
          }),
        );
      }
      sortOrder = targetSr;
    }
  }

  const row = {
    category: input.category,
    name: input.name,
    description: formatDescriptionWithLocation(input.description, input.location),
    quantity: input.quantity,
    unit: input.unit,
    image_url: input.image_path,
    ...(sortOrder !== undefined ? { sort_order: sortOrder } : {}),
  };
  const { error } = id
    ? await supabase.from("inventory_items").update(row as never).eq("id", id)
    : await supabase.from("inventory_items").insert(row as never);
  if (error) throw new Error(error.message);
}

export async function deleteItem(item: InventoryItem) {
  const { error } = await supabase.from("inventory_items").delete().eq("id", item.id);
  if (error) throw new Error(error.message);
  if (item.image_path) await supabase.storage.from(BUCKET).remove([item.image_path]);
}
