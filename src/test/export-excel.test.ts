import { describe, expect, it } from "vitest";
import writeXlsxFile, { type Image } from "write-excel-file/browser";
import { buildInventorySheetData } from "@/lib/export-excel";
import { filterInventoryRows, type InventoryItem } from "@/lib/inventory";

const SAMPLE_ITEMS: InventoryItem[] = [
  {
    id: "1",
    category: "boxes",
    name: "Cardboard Box",
    description: "Medium shipping carton",
    quantity: 25,
    unit: "pcs",
    image_path: "box.jpg",
    image_src: "https://example.com/box.jpg",
    created_at: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "2",
    category: "boxes",
    name: "Tape Roll",
    description: "Packing tape 2 inch",
    quantity: 12,
    unit: "pcs",
    image_path: null,
    image_src: null,
    created_at: "2026-01-01T00:01:00.000Z",
  },
];

// 1x1 transparent PNG
const TINY_PNG_BYTES = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196,
  137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

describe("filterInventoryRows", () => {
  it("preserves original Sr. No. when filtering by search", () => {
    const filtered = filterInventoryRows(SAMPLE_ITEMS, "tape");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.sr).toBe(2);
    expect(filtered[0]?.item.name).toBe("Tape Roll");
  });
});

describe("buildInventorySheetData", () => {
  it("puts Image in column 2 without URL text and sets row height for rows with embedded photos", () => {
    const rows = filterInventoryRows(SAMPLE_ITEMS, "");
    const embeddedImage: Image = {
      content: TINY_PNG_BYTES.buffer,
      contentType: "image/png",
      width: 84,
      height: 84,
      dpi: 96,
      anchor: { row: 2, column: 2 },
    };

    const { sheetName, columns, data, images } = buildInventorySheetData("food", rows, [embeddedImage]);

    expect(sheetName).toBe("Food Edible");
    expect(columns).toHaveLength(6);
    expect(images).toHaveLength(1);
    expect(data).toHaveLength(3);
    expect(data[0]?.map((c) => (typeof c === "object" && c !== null && "value" in c ? c.value : c))).toEqual([
      "Sr. No.",
      "Image",
      "Product Name",
      "Description",
      "Quantity",
      "Unit",
    ]);

    // Row 2 (item 1) has an embedded photo: empty Image cell value + 70pt row height.
    expect(data[1]?.[1]).toEqual({ type: String, value: "", alignVertical: "center", height: 70 });
    // Row 3 (item 2) has no photo: no custom row height.
    expect(data[2]?.[1]).toEqual({ type: String, value: "", alignVertical: "center" });
    expect(data[2]?.[2]).toEqual({ type: String, value: "Tape Roll", alignVertical: "center" });
  });

  it("generates a non-empty .xlsx Blob with embedded images", async () => {
    const rows = filterInventoryRows(SAMPLE_ITEMS, "");
    const embeddedImage: Image = {
      content: TINY_PNG_BYTES.buffer,
      contentType: "image/png",
      width: 84,
      height: 84,
      dpi: 96,
      anchor: { row: 2, column: 2 },
    };

    const { sheetName, columns, data, images } = buildInventorySheetData("boxes", rows, [embeddedImage]);
    const blob = await writeXlsxFile(data, { sheet: sheetName, columns, images, stickyRowsCount: 1 }).toBlob();

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
  });
});
