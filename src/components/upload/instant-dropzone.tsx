"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  FileArchive,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  copyText,
  deletePublicAsset,
  fetchHealth,
  loadHistory,
  publicConfirm,
  publicPresign,
  readFileAsDataURL,
  saveHistory,
  type PublicHistoryItem,
} from "@/lib/api-client";
import { buildEmbedSnippets, formatBytes } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type UploadStatus = "uploading" | "confirming" | "done" | "error";

interface UploadItem {
  id: string;
  file: File;
  progress: number;
  speedMBps: number;
  status: UploadStatus;
  cdnUrl?: string;
  deleteToken?: string;
  error?: string;
}

function putWithProgress(
  url: string,
  file: File,
  onProgress: (progress: number, speedMBps: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const startedAt = Date.now();
    xhr.open("PUT", url);
    // Content-Type mengikuti file; presigned URL R2 umumnya dibuat
    // dengan mime yang sama saat presign.
    xhr.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream",
    );
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.1);
      onProgress(
        Math.round((e.loaded / e.total) * 100),
        e.loaded / 1024 / 1024 / elapsed,
      );
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload ke storage gagal (HTTP ${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Upload gagal: koneksi bermasalah."));
    xhr.onabort = () => reject(new Error("Upload dibatalkan."));
    xhr.send(file);
  });
}

function fileIcon(mimeType: string) {
  if (mimeType.startsWith("image/")) return ImageIcon;
  if (mimeType.startsWith("video/")) return Film;
  if (mimeType.startsWith("audio/")) return Music;
  if (
    mimeType === "application/pdf" ||
    mimeType.startsWith("text/") ||
    mimeType.includes("officedocument")
  ) {
    return FileText;
  }
  return FileArchive;
}

const SNIPPET_LABELS = [
  { key: "html", label: "HTML <img>" },
  { key: "markdown", label: "Markdown" },
  { key: "css", label: "CSS url()" },
  { key: "json", label: "JSON" },
] as const;

export function InstantDropzone() {
  const [demoMode, setDemoMode] = useState<boolean | null>(null);
  const [healthFailed, setHealthFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<UploadItem[]>([]);
  const [history, setHistory] = useState<PublicHistoryItem[]>([]);
  const [openSnippet, setOpenSnippet] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const demoModeRef = useRef(false);

  useEffect(() => {
    setHistory(loadHistory());
    fetchHealth()
      .then((h) => {
        setDemoMode(h.demoMode);
        demoModeRef.current = h.demoMode;
      })
      .catch(() => {
        // API belum merespons (mis. route belum dibuat) — anggap demo
        // supaya uploader tetap bisa dipakai secara lokal.
        setHealthFailed(true);
        setDemoMode(true);
        demoModeRef.current = true;
      });
  }, []);

  const updateQueue = useCallback((id: string, patch: Partial<UploadItem>) => {
    setQueue((q) => q.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const uploadOne = useCallback(
    async (file: File) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const demo = demoModeRef.current;
      setQueue((q) => [
        ...q,
        { id, file, progress: 0, speedMBps: 0, status: "uploading" },
      ]);
      try {
        const presign = await publicPresign(
          {
            filename: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
          },
          demo,
        );
        let demoDataUrl: string | undefined;
        if (presign.uploadUrl) {
          await putWithProgress(presign.uploadUrl, file, (progress, speedMBps) =>
            updateQueue(id, { progress, speedMBps }),
          );
        } else {
          // Mode demo: tidak ada presigned URL — file dibaca lokal.
          updateQueue(id, { progress: 50 });
          demoDataUrl = await readFileAsDataURL(file);
          updateQueue(id, { progress: 90 });
        }
        updateQueue(id, { status: "confirming", progress: 100 });
        const confirmed = await publicConfirm(
          {
            key: presign.key,
            originalName: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            demoDataUrl,
          },
          demo,
        );
        const deleteToken =
          confirmed.asset.deleteToken ||
          confirmed.deleteUrl?.split("/").filter(Boolean).pop() ||
          "";
        const item: PublicHistoryItem = {
          cdnUrl: confirmed.cdnUrl,
          originalName: file.name,
          size: file.size,
          mimeType: file.type || "application/octet-stream",
          deleteToken,
          createdAt: new Date().toISOString(),
        };
        setHistory((h) => {
          const next = [item, ...h].slice(0, 50);
          saveHistory(next);
          return next;
        });
        updateQueue(id, {
          status: "done",
          progress: 100,
          cdnUrl: confirmed.cdnUrl,
          deleteToken,
        });
      } catch (err) {
        updateQueue(id, {
          status: "error",
          error: err instanceof Error ? err.message : "Upload gagal.",
        });
      }
    },
    [updateQueue],
  );

  const handleFiles = useCallback(
    (files: File[] | FileList) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      void Promise.all(list.map((f) => uploadOne(f)));
    },
    [uploadOne],
  );

  // Paste global: Ctrl+V / Cmd+V gambar dari clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        handleFiles(files);
        toast.success(`${files.length} gambar dari clipboard mulai diupload.`);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFiles]);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  const copyUrl = async (url: string) => {
    const ok = await copyText(url);
    if (ok) toast.success("CDN URL disalin.");
    else toast.error("Gagal menyalin URL.");
  };

  const copySnippet = async (
    item: PublicHistoryItem,
    kind: (typeof SNIPPET_LABELS)[number]["key"],
  ) => {
    const snippets = buildEmbedSnippets(item.cdnUrl, item.mimeType);
    const ok = await copyText(snippets[kind]);
    if (ok) toast.success(`Snippet ${SNIPPET_LABELS.find((s) => s.key === kind)?.label} disalin.`);
    else toast.error("Gagal menyalin snippet.");
    setOpenSnippet(null);
  };

  const removeHistory = async (item: PublicHistoryItem) => {
    setDeleting(item.cdnUrl);
    try {
      if (item.deleteToken) {
        await deletePublicAsset(item.deleteToken, demoModeRef.current);
      }
      setHistory((h) => {
        const next = h.filter((x) => x.cdnUrl !== item.cdnUrl);
        saveHistory(next);
        return next;
      });
      toast.success("Aset dihapus permanen.");
    } catch (err) {
      toast.error("Gagal menghapus di server.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleting(null);
    }
  };

  const clearQueue = () => setQueue((q) => q.filter((i) => i.status === "uploading" || i.status === "confirming"));

  return (
    <div className="w-full">
      {demoMode ? (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <span className="font-semibold">MODE DEMO</span> — storage / Firebase
            belum dikonfigurasi
            {healthFailed ? " (API tidak merespons)" : ""}. Upload di sini
            disimpan lokal di browser sebagai data URL, bukan di CDN sungguhan.
          </p>
        </div>
      ) : null}

      <div
        role="button"
        tabIndex={0}
        aria-label="Area upload: seret file ke sini atau klik untuk memilih"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
          dragging
            ? "border-emerald-400 bg-emerald-500/10"
            : "border-zinc-700 bg-zinc-900/60 hover:border-zinc-500"
        }`}
      >
        <UploadCloud className="mb-3 h-10 w-10 text-emerald-400" />
        <p className="text-lg font-semibold text-zinc-50">
          Seret &amp; letakkan file di sini
        </p>
        <p className="mt-1 text-sm text-zinc-400">
          atau <span className="text-emerald-400 underline">klik untuk memilih file</span> —
          bisa banyak file sekaligus. Tempel gambar dengan{" "}
          <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-xs">Ctrl+V</kbd>{" "}
          juga bisa.
        </p>
        <p className="mt-2 text-xs text-zinc-500">
          Tanpa login • Tanpa batas egress • URL CDN langsung
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files ?? []);
            e.target.value = "";
          }}
        />
      </div>

      {queue.length > 0 ? (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-zinc-300">Upload berjalan</h3>
            <button
              onClick={clearQueue}
              className="text-xs text-zinc-500 hover:text-zinc-300"
            >
              Bersihkan yang selesai
            </button>
          </div>
          {queue.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-3"
            >
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-100">
                    {item.file.name}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {formatBytes(item.file.size)}
                    {item.status === "uploading" && item.speedMBps > 0
                      ? ` • ${item.speedMBps.toFixed(2)} MB/s`
                      : ""}
                    {item.status === "confirming" ? " • Mengonfirmasi…" : ""}
                    {item.status === "done" ? " • Selesai" : ""}
                  </p>
                </div>
                {item.status === "uploading" || item.status === "confirming" ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                ) : item.status === "done" ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <X className="h-4 w-4 text-red-400" />
                )}
                {item.status !== "uploading" && item.status !== "confirming" ? (
                  <button
                    aria-label="Hapus dari daftar"
                    onClick={() =>
                      setQueue((q) => q.filter((x) => x.id !== item.id))
                    }
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    item.status === "error" ? "bg-red-500" : "bg-emerald-500"
                  }`}
                  style={{ width: `${item.progress}%` }}
                />
              </div>
              {item.status === "error" ? (
                <p className="mt-1.5 text-xs text-red-400">{item.error}</p>
              ) : null}
              {item.status === "done" && item.cdnUrl ? (
                <div className="mt-2 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-zinc-950 px-2 py-1 font-mono text-xs text-cyan-300">
                    {item.cdnUrl}
                  </code>
                  <Button size="sm" variant="secondary" onClick={() => copyUrl(item.cdnUrl ?? "")}>
                    <Copy className="h-3.5 w-3.5" /> Salin
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="mt-8">
          <h3 className="mb-3 text-sm font-medium text-zinc-300">
            Riwayat upload di browser ini
            <span className="ml-2 text-xs font-normal text-zinc-500">
              tersimpan di localStorage — hapus riwayat browser akan menghilangkannya
            </span>
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((item) => {
              const Icon = fileIcon(item.mimeType);
              return (
                <div
                  key={item.cdnUrl}
                  className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900"
                >
                  <div className="flex h-32 items-center justify-center bg-zinc-950">
                    {item.mimeType.startsWith("image/") ? (
                      <img
                        src={item.cdnUrl}
                        alt={item.originalName}
                        className="h-full w-full object-contain"
                        loading="lazy"
                      />
                    ) : (
                      <Icon className="h-10 w-10 text-zinc-600" />
                    )}
                  </div>
                  <div className="p-3">
                    <p className="truncate text-sm font-medium text-zinc-100" title={item.originalName}>
                      {item.originalName}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {formatBytes(item.size)} • {item.mimeType}
                    </p>
                    <code className="mt-2 block truncate rounded bg-zinc-950 px-2 py-1 font-mono text-[11px] text-cyan-300">
                      {item.cdnUrl}
                    </code>
                    <div className="mt-3 flex items-center gap-2">
                      <Button size="sm" variant="secondary" onClick={() => copyUrl(item.cdnUrl)}>
                        <Copy className="h-3.5 w-3.5" /> Copy URL
                      </Button>
                      <div className="relative">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setOpenSnippet((cur) =>
                              cur === item.cdnUrl ? null : item.cdnUrl,
                            )
                          }
                        >
                          Snippet <ChevronDown className="h-3.5 w-3.5" />
                        </Button>
                        {openSnippet === item.cdnUrl ? (
                          <div className="absolute bottom-full left-0 z-10 mb-1 w-44 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
                            {SNIPPET_LABELS.map((s) => (
                              <button
                                key={s.key}
                                onClick={() => copySnippet(item, s.key)}
                                className="block w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                              >
                                {s.label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <button
                        aria-label={`Hapus permanen ${item.originalName}`}
                        onClick={() => void removeHistory(item)}
                        disabled={deleting === item.cdnUrl}
                        className="ml-auto rounded-md p-2 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
                      >
                        {deleting === item.cdnUrl ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
