import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { FileSpreadsheet, ImageIcon, Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CATEGORIES,
  STOCK_LOCATIONS,
  UNITS,
  deleteItem,
  filterInventoryRows,
  getStockLocationLabel,
  inventoryQuery,
  saveItem,
  uploadImage,
  type Category,
  type InventoryItem,
  type InventorySort,
  type LocationFilter,
  type StockLocation,
} from "@/lib/inventory";
import { exportInventoryToExcel } from "@/lib/export-excel";

export const Route = createFileRoute("/inventory")({
  validateSearch: (search: Record<string, unknown>): { tab: Category } => ({
    tab: search["tab"] === "food" ? "food" : "boxes",
  }),
  head: () => ({
    meta: [
      { title: "Inventory — Boxes & Food Items" },
      { name: "description", content: "Simple inventory sheet for boxes and food items." },
      { property: "og:title", content: "Inventory — Boxes & Food Items" },
      { property: "og:description", content: "Simple inventory sheet for boxes and food items." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InventoryPage,
});

function InventoryPage() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [search, setSearch] = useState("");
  const [exactQtyInput, setExactQtyInput] = useState("");
  const [sortBy, setSortBy] = useState<InventorySort>("sr");
  const [locationFilter, setLocationFilter] = useState<LocationFilter>("all");
  const [editing, setEditing] = useState<InventoryItem | "new" | null>(null);
  const [exporting, setExporting] = useState(false);
  const { data: items = [] } = useQuery(inventoryQuery(tab));
  const exactQty = exactQtyInput.trim() === "" ? null : Number(exactQtyInput);
  const filterOptions = {
    exactQty: exactQty !== null && !Number.isNaN(exactQty) ? exactQty : null,
    sortBy,
    location: locationFilter,
  };
  const exportRows = filterInventoryRows(items, search, filterOptions);
  const label = CATEGORIES.find((c) => c.value === tab)?.label ?? "";

  async function handleExport() {
    if (exportRows.length === 0) return;
    setExporting(true);
    try {
      const { fileName, failedCount } = await exportInventoryToExcel(tab, exportRows);
      if (failedCount > 0) {
        toast.warning(`Exported ${fileName} (${failedCount} photo${failedCount === 1 ? "" : "s"} could not be loaded)`);
      } else {
        toast.success(`Exported ${fileName}`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to export Excel file");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Package className="h-4 w-4" />
          </div>
          <span className="font-semibold text-foreground">Inventory</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-4 flex flex-wrap items-center gap-3 border-b">
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => navigate({ to: ".", search: { tab: c.value } })}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${tab === c.value
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full max-w-xs sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={`Search ${label}...`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8"
              />
            </div>
            <Input
              type="number"
              min="0"
              step="any"
              placeholder="Exact qty (==)"
              aria-label="Exact quantity filter"
              value={exactQtyInput}
              onChange={(e) => setExactQtyInput(e.target.value)}
              className="w-32"
            />
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as InventorySort)}>
              <SelectTrigger className="w-40" aria-label="Sort inventory">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sr">Default (Sr. No.)</SelectItem>
                <SelectItem value="qty_asc">Qty: Low → High</SelectItem>
                <SelectItem value="qty_desc">Qty: High → Low</SelectItem>
              </SelectContent>
            </Select>
            <Select value={locationFilter} onValueChange={(v) => setLocationFilter(v as LocationFilter)}>
              <SelectTrigger className="w-36" aria-label="Filter by stock location">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                {STOCK_LOCATIONS.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
                <SelectItem value="empty">Empty</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={handleExport} disabled={exporting || exportRows.length === 0}>
              <FileSpreadsheet className="h-4 w-4" /> {exporting ? "Exporting…" : "Export Excel"}
            </Button>
            <Button onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" /> Add item
            </Button>
          </div>
        </div>

        <Suspense fallback={<p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>}>
          <ItemsTable
            category={tab}
            search={search}
            exactQty={filterOptions.exactQty}
            sortBy={sortBy}
            location={locationFilter}
            onEdit={setEditing}
          />
        </Suspense>
      </main>

      {editing && (
        <ItemDialog
          key={editing === "new" ? "new" : editing.id}
          category={tab}
          item={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

const LOCATION_BADGE_STYLES: Record<StockLocation, string> = {
  upstairs: "border-blue-200 bg-blue-100 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200",
  downstairs: "border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  swra: "border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
};

function ItemsTable({
  category,
  search,
  exactQty,
  sortBy,
  location,
  onEdit,
}: {
  category: Category;
  search: string;
  exactQty: number | null;
  sortBy: InventorySort;
  location: LocationFilter;
  onEdit: (i: InventoryItem) => void;
}) {
  const { data } = useSuspenseQuery(inventoryQuery(category));
  const qc = useQueryClient();
  const [preview, setPreview] = useState<InventoryItem | null>(null);
  const del = useMutation({
    mutationFn: deleteItem,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory", category] });
      toast.success("Item deleted");
    },
    onError: (e) => toast.error(e.message),
  });

  const rows = filterInventoryRows(data, search, { exactQty, sortBy, location });

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="border-b bg-muted px-4 py-2 text-xs text-muted-foreground">
        {rows.length === data.length
          ? `${data.length} item${data.length === 1 ? "" : "s"}`
          : `${rows.length} of ${data.length} item${data.length === 1 ? "" : "s"}`}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="w-16 px-4 py-2 font-medium">Sr. No.</th>
              <th className="w-20 px-4 py-2 font-medium">Image</th>
              <th className="px-4 py-2 font-medium">Product Name</th>
              <th className="px-4 py-2 font-medium">Description</th>
              <th className="w-24 px-4 py-2 text-right font-medium">Quantity</th>
              <th className="w-20 px-4 py-2 font-medium">Unit</th>
              <th className="w-28 px-4 py-2 font-medium">Location</th>
              <th className="w-24 px-4 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                  {data.length === 0 ? "No items yet. Click “Add item” to start." : "No matching items."}
                </td>
              </tr>
            )}
            {rows.map(({ item, sr }, index) => (
              <tr key={item.id} className="border-b last:border-0 hover:bg-muted/50">
                <td className="px-4 py-2 text-muted-foreground">{sr}</td>
                <td className="px-4 py-2">
                  {item.image_src ? (
                    <button type="button" onClick={() => setPreview(item)} aria-label={`View image of ${item.name}`}>
                      <img
                        src={item.image_src}
                        alt={item.name}
                        width={96}
                        height={96}
                        loading={index < 6 ? "eager" : "lazy"}
                        fetchPriority={index === 0 ? "high" : "auto"}
                        decoding="async"
                        className="h-24 w-24 rounded object-cover border"
                      />
                    </button>
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded border bg-muted">
                      <ImageIcon className="h-4 w-4 text-muted-foreground" />
                    </div>
                  )}
                </td>
                <td className="px-4 py-2 font-medium text-foreground">{item.name}</td>
                <td className="max-w-md px-4 py-2 text-muted-foreground">{item.description}</td>
                <td className="px-4 py-2 text-right tabular-nums">{item.quantity}</td>
                <td className="px-4 py-2 text-muted-foreground">{item.unit}</td>
                <td className="px-4 py-2 text-muted-foreground">
                  {item.location ? (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${LOCATION_BADGE_STYLES[item.location]}`}
                    >
                      {getStockLocationLabel(item.location)}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-4 py-2">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} onClick={() => onEdit(item)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${item.name}`}
                      onClick={() => {
                        if (confirm(`Delete "${item.name}"?`)) del.mutate(item);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{preview?.name}</DialogTitle>
          </DialogHeader>
          {preview?.image_src && <img src={preview.image_src} alt={preview.name} className="w-full rounded" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ItemDialog({
  category,
  item,
  onClose,
}: {
  category: Category;
  item: InventoryItem | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: items = [], isPending: itemsLoading } = useQuery(inventoryQuery(category));
  const currentIndex = item ? items.findIndex((i) => i.id === item.id) : -1;
  const currentSr = currentIndex !== -1 ? currentIndex + 1 : items.length + 1;
  const maxSr = item ? Math.max(1, items.length) : items.length + 1;

  const [srInput, setSrInput] = useState<string | null>(null);
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 0));
  const [unit, setUnit] = useState(item?.unit ?? "pcs");
  const [location, setLocation] = useState<StockLocation | "none">(item?.location || "none");
  const [file, setFile] = useState<File | null>(null);

  const srValue = srInput ?? String(currentSr);
  const parsedSr = Number(srValue);
  const isValidSr = srValue.trim() !== "" && Number.isInteger(parsedSr) && parsedSr >= 1 && parsedSr <= maxSr;

  let srHint: string | null = null;
  if (!itemsLoading && isValidSr) {
    if (!item && parsedSr <= items.length) {
      srHint = `Inserts at #${parsedSr} and carries forward #${parsedSr}–#${items.length}.`;
    } else if (item && currentIndex !== -1 && parsedSr !== currentSr) {
      srHint =
        parsedSr < currentSr
          ? `Moves from #${currentSr} to #${parsedSr} and carries forward #${parsedSr}–#${currentSr - 1}.`
          : `Moves from #${currentSr} to #${parsedSr} and shifts #${currentSr + 1}–#${parsedSr} up.`;
    }
  }

  const save = useMutation({
    mutationFn: async (targetSr: number) => {
      let image_path = item?.image_path ?? null;
      if (file) image_path = await uploadImage(file);
      await saveItem(
        {
          category,
          name: name.trim(),
          description: description.trim(),
          location: location === "none" ? "" : location,
          quantity: Number(quantity) || 0,
          unit,
          image_path,
        },
        item?.id,
        { targetSr, items },
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory", category] });
      toast.success(item ? "Item updated" : "Item added");
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? "Edit item" : "Add item"}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (itemsLoading) return;
            if (!isValidSr) {
              toast.error(`Sr. No. must be a whole number between 1 and ${maxSr}`);
              return;
            }
            if (!name.trim()) {
              toast.error("Product name is required");
              return;
            }
            save.mutate(parsedSr);
          }}
        >
          <div className="space-y-1.5">
            <div className="grid grid-cols-[6rem_1fr] gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="srNo">Sr. No.</Label>
                <Input
                  id="srNo"
                  type="number"
                  min={1}
                  max={maxSr}
                  step={1}
                  disabled={itemsLoading}
                  value={srValue}
                  onChange={(e) => setSrInput(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="name">Product Name</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
            </div>
            {srHint && <p className="text-xs text-muted-foreground">{srHint}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="description">Description</Label>
            <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="quantity">Quantity</Label>
              <Input id="quantity" type="number" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="unit">Unit</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger id="unit">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="location">Stock Location</Label>
            <Select value={location} onValueChange={(v) => setLocation(v as StockLocation | "none")}>
              <SelectTrigger id="location">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Empty (Unassigned)</SelectItem>
                {STOCK_LOCATIONS.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="image">Image</Label>
            <Input id="image" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {item?.image_src && !file && <p className="text-xs text-muted-foreground">Leave empty to keep the current image.</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={itemsLoading || save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
