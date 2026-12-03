import type { Image, SheetData, SheetOptions } from "write-excel-file/browser";
import { getStockLocationLabel, type Category, type InventoryItem, type InventoryRow } from "@/lib/inventory";

type ExcelColumns = NonNullable<SheetOptions<Blob>["columns"]>;

const SHEET_NAMES: Record<Category, string> = {
  boxes: "Boxes",
  food: "Food Edible",
};

const COLUMNS: ExcelColumns = [
  { width: 10 },
  { width: 14 },
  { width: 28 },
  { width: 42 },
  { width: 12 },
  { width: 10 },
  { width: 14 },
];

const THUMBNAIL_MAX_PX = 84;
const CANVAS_MAX_PX = THUMBNAIL_MAX_PX * 2;
const IMAGE_ROW_HEIGHT_PT = 70;
const IMAGE_DPI = 96;
const FETCH_CONCURRENCY = 6;

async function decodeImageDimensions(
  blob: Blob,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void } | null> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => {
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
      },
    };
  }

  if (typeof Image === "undefined" || typeof URL === "undefined") return null;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode image"));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => {
        ctx.drawImage(img, 0, 0, w, h);
      },
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }
  return new Response(blob).arrayBuffer();
}

async function normalizeImageForExcel(
  blob: Blob,
): Promise<{ content: ArrayBuffer; contentType: string; width: number; height: number } | null> {
  if (typeof document !== "undefined") {
    try {
      const decoded = await decodeImageDimensions(blob);
      if (decoded && decoded.width > 0 && decoded.height > 0) {
        const displayScale = Math.min(1, THUMBNAIL_MAX_PX / Math.max(decoded.width, decoded.height));
        const width = Math.max(1, Math.round(decoded.width * displayScale));
        const height = Math.max(1, Math.round(decoded.height * displayScale));

        const renderScale = Math.min(1, CANVAS_MAX_PX / Math.max(decoded.width, decoded.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(decoded.width * renderScale));
        canvas.height = Math.max(1, Math.round(decoded.height * renderScale));

        const ctx = canvas.getContext("2d");
        if (ctx) {
          const outputType = blob.type === "image/png" ? "image/png" : "image/jpeg";
          if (outputType === "image/jpeg") {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          decoded.draw(ctx, canvas.width, canvas.height);
          const converted = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((out) => resolve(out), outputType, 0.85),
          );
          if (converted) {
            return { content: await blobToArrayBuffer(converted), contentType: outputType, width, height };
          }
        }
      }
    } catch {
      // Fall through to raw image check below.
    }
  }

  if (blob.type === "image/png" || blob.type === "image/jpeg") {
    return {
      content: await blobToArrayBuffer(blob),
      contentType: blob.type,
      width: THUMBNAIL_MAX_PX,
      height: THUMBNAIL_MAX_PX,
    };
  }
  return null;
}

async function loadExcelImage(item: InventoryItem, excelRow: number): Promise<Image | null> {
  if (!item.image_src) return null;
  const response = await fetch(item.image_src);
  if (!response.ok) return null;

  const rawBlob = await response.blob();
  const normalized = await normalizeImageForExcel(rawBlob);
  if (!normalized) return null;

  return {
    content: normalized.content,
    contentType: normalized.contentType,
    width: normalized.width,
    height: normalized.height,
    dpi: IMAGE_DPI,
    anchor: { row: excelRow, column: 2 },
    offsetX: 6,
    offsetY: 4,
    title: item.name,
    ...(item.description ? { description: item.description } : {}),
  };
}

async function loadImagesInBatches(rows: InventoryRow[]): Promise<{ images: Image[]; failedCount: number }> {
  const images: Image[] = [];
  let failedCount = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < rows.length) {
      const idx = cursor++;
      const row = rows[idx];
      if (!row || !row.item.image_src) continue;
      try {
        const img = await loadExcelImage(row.item, idx + 2);
        if (img) {
          images.push(img);
        } else {
          failedCount++;
        }
      } catch {
        failedCount++;
      }
    }
  }

  const workerCount = Math.min(FETCH_CONCURRENCY, rows.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  images.sort((a, b) => a.anchor.row - b.anchor.row);
  return { images, failedCount };
}

/**
 * Builds the header, data rows, and embedded image anchors for an Excel inventory sheet.
 */
export function buildInventorySheetData(
  category: Category,
  rows: InventoryRow[],
  embeddedImages: Image[] = [],
): {
  sheetName: string;
  columns: ExcelColumns;
  data: SheetData;
  images: Image[];
} {
  const headerStyle = {
    fontWeight: "bold" as const,
    backgroundColor: "#f3f4f6",
  };

  const headerRow: SheetData[number] = [
    { value: "Sr. No.", ...headerStyle },
    { value: "Image", ...headerStyle },
    { value: "Product Name", ...headerStyle },
    { value: "Description", ...headerStyle },
    { value: "Quantity", ...headerStyle, align: "right" as const },
    { value: "Unit", ...headerStyle },
    { value: "Location", ...headerStyle },
  ];

  const imageRows = new Set(embeddedImages.map((img) => img.anchor.row));

  const dataRows: SheetData = rows.map(({ item, sr }, idx) => {
    const hasImage = imageRows.has(idx + 2);
    return [
      { type: Number, value: sr, alignVertical: "center" },
      { type: String, value: "", alignVertical: "center", ...(hasImage ? { height: IMAGE_ROW_HEIGHT_PT } : {}) },
      { type: String, value: item.name, alignVertical: "center" },
      { type: String, value: item.description, wrap: true, alignVertical: "center" },
      { type: Number, value: item.quantity, alignVertical: "center" },
      { type: String, value: item.unit, alignVertical: "center" },
      { type: String, value: getStockLocationLabel(item.location), alignVertical: "center" },
    ];
  });

  return {
    sheetName: SHEET_NAMES[category],
    columns: COLUMNS,
    data: [headerRow, ...dataRows],
    images: embeddedImages,
  };
}

/**
 * Downloads an `.xlsx` file with embedded item photos for the given inventory rows.
 */
export async function exportInventoryToExcel(
  category: Category,
  rows: InventoryRow[],
): Promise<{ fileName: string; embeddedCount: number; failedCount: number }> {
  const [{ default: writeXlsxFile }, { images, failedCount }] = await Promise.all([
    import("write-excel-file/browser"),
    loadImagesInBatches(rows),
  ]);

  const { sheetName, columns, data } = buildInventorySheetData(category, rows, images);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `inventory-${category}-${dateStamp}.xlsx`;

  await writeXlsxFile(data, {
    sheet: sheetName,
    columns,
    stickyRowsCount: 1,
    ...(images.length ? { images } : {}),
  }).toFile(fileName);

  return { fileName, embeddedCount: images.length, failedCount };
}
