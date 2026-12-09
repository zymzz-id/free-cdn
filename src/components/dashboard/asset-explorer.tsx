"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  FileArchive,
  FileText,
  Film,
  Folder,
  FolderPlus,
  Grid3X3,
  Home,
  Image as ImageIcon,
  List,
  Loader2,
  Move,
  Music,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { AssetDoc, ProjectDoc } from "@/types/firestore";
import {
  deleteAsset,
  listProjectAssets,
  updateAsset,
} from "@/lib/api-client";
import { formatBytes, formatDateTime } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { AssetPreviewModal } from "@/components/dashboard/asset-preview-modal";

type FilterKind = "all" | "image" | "video" | "document" | "font-code";
type ViewMode = "grid" | "list";

function assetKind(mime: string): "image" | "video" | "document" | "font-code" | "other" {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (
    mime === "application/pdf" ||
    mime.startsWith("text/plain") ||
    mime.includes("officedocument") ||
    mime.includes("msword") ||
    mime === "application/msword"
  ) {
    return "document";
  }
  if (
    mime.startsWith("font/") ||
    mime === "text/css" ||
    mime === "application/javascript" ||
    mime === "text/javascript" ||
    mime === "application/json"
  ) {
    return "font-code";
  }
  return "other";
}

function kindIcon(mime: string) {
  const kind = assetKind(mime);
  if (kind === "image") return ImageIcon;
  if (kind === "video") return Film;
  if (mime.startsWith("audio/")) return Music;
  if (kind === "document") return FileText;
  return FileArchive;
}

const FILTERS: { key: FilterKind; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: "image", label: "Gambar" },
  { key: "video", label: "Video" },
  { key: "document", label: "Dokumen" },
  { key: "font-code", label: "Font & Kode" },
];

export interface AssetExplorerProps {
  project: ProjectDoc;
  getToken: () => Promise<string | null>;
  folderPath: string;
  onFolderChange: (path: string) => void;
  /** Naikkan nilainya untuk memaksa muat ulang daftar aset. */
  refreshKey: number;
}

export function AssetExplorer({
  project,
  getToken,
  folderPath,
  onFolderChange,
  refreshKey,
}: AssetExplorerProps) {
  const [assets, setAssets] = useState<AssetDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKind>("all");
  const [view, setView] = useState<ViewMode>("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [previewAsset, setPreviewAsset] = useState<AssetDoc | null>(null);
  const [customFolders, setCustomFolders] = useState<string[]>([]);
  const [newFolderName, setNewFolderName] = useState("");
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [moveTarget, setMoveTarget] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<AssetDoc[] | null>(null);
  const [busy, setBusy] = useState(false);

  const foldersKey = `fcdn_folders_${project.id}`;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(foldersKey);
      setCustomFolders(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setCustomFolders([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const list = await listProjectAssets(token, project.id);
        if (!cancelled) setAssets(list);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Gagal memuat aset.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, refreshKey]);

  const allFolders = useMemo(() => {
    const fromAssets = new Set<string>();
    for (const a of assets) {
      const fp = a.folderPath || "/";
      if (fp !== "/") fromAssets.add(fp);
      // Daftarkan juga semua parent agar breadcrumb lengkap.
      const parts = fp.split("/").filter(Boolean);
      for (let i = 1; i < parts.length; i++) {
        fromAssets.add(`/${parts.slice(0, i).join("/")}`);
      }
    }
    for (const f of customFolders) fromAssets.add(f);
    return Array.from(fromAssets).sort();
  }, [assets, customFolders]);

  const subfolders = useMemo(() => {
    const prefix = folderPath === "/" ? "/" : `${folderPath}/`;
    return allFolders
      .filter((f) => f.startsWith(prefix) && f !== folderPath)
      .filter((f) => f.slice(prefix.length).split("/").filter(Boolean).length === 1);
  }, [allFolders, folderPath]);

  const visibleAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if ((a.folderPath || "/") !== folderPath) return false;
      if (filter !== "all" && assetKind(a.mimeType) !== filter) return false;
      if (q && !a.originalName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [assets, folderPath, filter, search]);

  const segments = useMemo(
    () => folderPath.split("/").filter(Boolean),
    [folderPath],
  );

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelected(new Set(visibleAssets.map((a) => a.id)));
  };

  const createFolder = () => {
    const name = newFolderName.trim().replace(/\//g, "-");
    if (!name) return;
    const path = folderPath === "/" ? `/${name}` : `${folderPath}/${name}`;
    if (allFolders.includes(path)) {
      toast.error(`Folder "${path}" sudah ada.`);
      return;
    }
    const next = [...customFolders, path];
    setCustomFolders(next);
    try {
      localStorage.setItem(foldersKey, JSON.stringify(next));
    } catch {
      /* abaikan */
    }
    setNewFolderName("");
    setShowNewFolder(false);
    onFolderChange(path);
  };

  const moveSelected = async () => {
    if (selected.size === 0 || !moveTarget) return;
    setBusy(true);
    try {
      const token = await getToken();
      const ids = Array.from(selected);
      await Promise.all(
        ids.map((id) => updateAsset(token, project.id, id, { folderPath: moveTarget })),
      );
      setAssets((prev) =>
        prev.map((a) => (ids.includes(a.id) ? { ...a, folderPath: moveTarget } : a)),
      );
      toast.success(`${ids.length} aset dipindah ke ${moveTarget}.`);
      setSelected(new Set());
      setMoveTarget("");
    } catch (err) {
      toast.error("Gagal memindah aset.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const deleteConfirmed = async () => {
    if (!confirmDelete || confirmDelete.length === 0) return;
    setBusy(true);
    try {
      const token = await getToken();
      const ids = confirmDelete.map((a) => a.id);
      await Promise.all(ids.map((id) => deleteAsset(token, project.id, id)));
      setAssets((prev) => prev.filter((a) => !ids.includes(a.id)));
      toast.success(`${ids.length} aset dihapus.`);
      setSelected(new Set());
      setConfirmDelete(null);
    } catch (err) {
      toast.error("Gagal menghapus aset.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const selectedAssets = assets.filter((a) => selected.has(a.id));

  return (
    <div>
      {/* Breadcrumb + aksi */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav className="flex min-w-0 flex-1 items-center gap-1 text-sm" aria-label="Breadcrumb">
          <button
            onClick={() => onFolderChange("/")}
            className={`flex items-center gap-1 rounded px-1.5 py-1 hover:bg-zinc-800 ${
              folderPath === "/" ? "font-semibold text-emerald-400" : "text-zinc-300"
            }`}
          >
            <Home className="h-4 w-4" /> {project.slug}
          </button>
          {segments.map((seg, i) => {
            const path = `/${segments.slice(0, i + 1).join("/")}`;
            const isLast = i === segments.length - 1;
            return (
              <span key={path} className="flex items-center gap-1">
                <ChevronRight className="h-4 w-4 text-zinc-600" />
                <button
                  onClick={() => onFolderChange(path)}
                  className={`rounded px-1.5 py-1 hover:bg-zinc-800 ${
                    isLast ? "font-semibold text-emerald-400" : "text-zinc-300"
                  }`}
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </nav>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowNewFolder((v) => !v)}
        >
          <FolderPlus className="h-4 w-4" /> Folder Baru
        </Button>
        <div className="flex rounded-lg border border-zinc-700">
          <button
            aria-label="Tampilan grid"
            onClick={() => setView("grid")}
            className={`rounded-l-lg p-2 ${view === "grid" ? "bg-zinc-800 text-emerald-400" : "text-zinc-400"}`}
          >
            <Grid3X3 className="h-4 w-4" />
          </button>
          <button
            aria-label="Tampilan list"
            onClick={() => setView("list")}
            className={`rounded-r-lg p-2 ${view === "list" ? "bg-zinc-800 text-emerald-400" : "text-zinc-400"}`}
          >
            <List className="h-4 w-4" />
          </button>
        </div>
      </div>

      {showNewFolder ? (
        <div className="mb-4 flex gap-2">
          <Input
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Nama folder, mis. images"
            onKeyDown={(e) => {
              if (e.key === "Enter") createFolder();
            }}
          />
          <Button onClick={createFolder} disabled={!newFolderName.trim()}>
            Buat
          </Button>
          <Button variant="ghost" onClick={() => setShowNewFolder(false)}>
            Batal
          </Button>
        </div>
      ) : null}

      {/* Search + filter */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama aset…"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                filter === f.key
                  ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Toolbar bulk */}
      {selected.size > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
          <span className="text-sm text-emerald-200">
            {selected.size} aset dipilih
          </span>
          <select
            value={moveTarget}
            onChange={(e) => setMoveTarget(e.target.value)}
            className="h-8 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
            aria-label="Pindah ke folder"
          >
            <option value="">Pindah ke…</option>
            <option value="/">/ (root)</option>
            {allFolders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <Button size="sm" variant="secondary" onClick={moveSelected} disabled={!moveTarget || busy}>
            <Move className="h-3.5 w-3.5" /> Pindah
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => setConfirmDelete(selectedAssets)}
            disabled={busy}
          >
            <Trash2 className="h-3.5 w-3.5" /> Hapus
          </Button>
          <button
            onClick={() => setSelected(new Set())}
            className="ml-auto text-xs text-zinc-400 hover:text-zinc-200"
          >
            Batalkan pilihan
          </button>
        </div>
      ) : (
        <div className="mb-4 flex items-center justify-between text-xs text-zinc-500">
          <span>
            {visibleAssets.length} aset di folder ini
            {search ? ` • cocok dengan "${search}"` : ""}
          </span>
          {visibleAssets.length > 0 ? (
            <button onClick={selectAllVisible} className="hover:text-zinc-300">
              Pilih semua di folder ini
            </button>
          ) : null}
        </div>
      )}

      {!loading && !error && assets.length === 0 && (project.totalAssets ?? 0) > 0 ? (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Project ini tercatat memiliki {project.totalAssets} aset, tetapi API
          belum menyediakan daftar aset (belum ada endpoint list aset untuk
          project). Upload baru lewat drawer di atas tetap tercatat, dan akan
          muncul di sini setelah endpoint{" "}
          <code className="font-mono">GET /api/projects/[id]/assets</code>{" "}
          tersedia.
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin" /> Memuat aset…
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      ) : (
        <>
          {/* Subfolder */}
          {subfolders.length > 0 ? (
            <div className={`mb-4 grid gap-2 ${view === "grid" ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" : "grid-cols-1"}`}>
              {subfolders.map((f) => (
                <button
                  key={f}
                  onClick={() => onFolderChange(f)}
                  className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-left text-sm text-zinc-200 hover:border-zinc-600"
                >
                  <Folder className="h-5 w-5 shrink-0 text-amber-400" />
                  <span className="truncate">{f.split("/").pop()}</span>
                  <Badge variant="zinc" className="ml-auto">
                    {assets.filter((a) => (a.folderPath || "/") === f).length}
                  </Badge>
                </button>
              ))}
            </div>
          ) : null}

          {visibleAssets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 px-6 py-14 text-center">
              <Folder className="mx-auto mb-3 h-10 w-10 text-zinc-700" />
              <p className="font-medium text-zinc-300">
                {search || filter !== "all"
                  ? "Tidak ada aset yang cocok."
                  : "Folder ini masih kosong."}
              </p>
              <p className="mt-1 text-sm text-zinc-500">
                {search || filter !== "all"
                  ? "Coba kata kunci atau filter lain."
                  : "Upload aset pertama kamu dengan tombol Upload Aset di atas."}
              </p>
            </div>
          ) : view === "grid" ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visibleAssets.map((asset) => {
                const Icon = kindIcon(asset.mimeType);
                const checked = selected.has(asset.id);
                return (
                  <div
                    key={asset.id}
                    className={`group overflow-hidden rounded-xl border bg-zinc-900 transition-colors ${
                      checked ? "border-emerald-500" : "border-zinc-800 hover:border-zinc-600"
                    }`}
                  >
                    <button
                      onClick={() => setPreviewAsset(asset)}
                      className="relative block h-32 w-full bg-zinc-950"
                      aria-label={`Pratinjau ${asset.originalName}`}
                    >
                      {asset.mimeType.startsWith("image/") ? (
                        <img
                          src={asset.cdnUrl}
                          alt={asset.originalName}
                          className="h-full w-full object-contain"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center">
                          <Icon className="h-10 w-10 text-zinc-600" />
                        </span>
                      )}
                    </button>
                    <div className="p-3">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(asset.id)}
                          aria-label={`Pilih ${asset.originalName}`}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-zinc-100" title={asset.originalName}>
                            {asset.originalName}
                          </p>
                          <p className="mt-0.5 text-xs text-zinc-500">
                            {formatBytes(asset.size)} • {formatDateTime(asset.createdAt)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-zinc-800">
              {visibleAssets.map((asset) => {
                const Icon = kindIcon(asset.mimeType);
                const checked = selected.has(asset.id);
                return (
                  <div
                    key={asset.id}
                    className={`flex items-center gap-3 border-b border-zinc-800 bg-zinc-900 px-3 py-2.5 last:border-b-0 ${
                      checked ? "bg-emerald-500/5" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(asset.id)}
                      aria-label={`Pilih ${asset.originalName}`}
                      className="h-4 w-4 shrink-0 accent-emerald-500"
                    />
                    <button
                      onClick={() => setPreviewAsset(asset)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {asset.mimeType.startsWith("image/") ? (
                        <img
                          src={asset.cdnUrl}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded border border-zinc-800 object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-950">
                          <Icon className="h-5 w-5 text-zinc-500" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-zinc-100">
                          {asset.originalName}
                        </span>
                        <span className="block truncate text-xs text-zinc-500">
                          {asset.mimeType} • {formatBytes(asset.size)}
                        </span>
                      </span>
                      <span className="hidden shrink-0 text-xs text-zinc-500 sm:block">
                        {formatDateTime(asset.createdAt)}
                      </span>
                    </button>
                    <button
                      aria-label={`Hapus ${asset.originalName}`}
                      onClick={() => setConfirmDelete([asset])}
                      className="rounded p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <Dialog
        open={confirmDelete !== null}
        onOpenChange={(v) => {
          if (!v) setConfirmDelete(null);
        }}
        title="Hapus aset?"
        description="Aset yang dihapus tidak bisa dikembalikan. URL CDN-nya akan berhenti merespons."
      >
        <div className="space-y-3">
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-zinc-950 p-3 text-sm text-zinc-300">
            {(confirmDelete ?? []).map((a) => (
              <li key={a.id} className="truncate font-mono text-xs">
                {a.originalName}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
            <Button variant="danger" onClick={deleteConfirmed} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Hapus Permanen
            </Button>
          </div>
        </div>
      </Dialog>

      <AssetPreviewModal
        asset={previewAsset}
        projectSlug={project.slug}
        onClose={() => setPreviewAsset(null)}
      />
    </div>
  );
}
