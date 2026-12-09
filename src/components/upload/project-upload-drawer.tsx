"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Loader2,
  RotateCcw,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  projectConfirm,
  projectPresign,
  readFileAsDataURL,
} from "@/lib/api-client";
import { formatBytes } from "@/lib/formatters";
import { Button } from "@/components/ui/button";

type QueueStatus = "uploading" | "confirming" | "done" | "error";

interface QueueItem {
  id: string;
  file: File;
  progress: number;
  speedMBps: number;
  status: QueueStatus;
  error?: string;
}

export interface ProjectUploadDrawerProps {
  projectId: string;
  projectSlug: string;
  /** Folder virtual tujuan upload, mis. "/" atau "/images". */
  folderPath?: string;
  getToken: () => Promise<string | null>;
  onUploaded: () => void;
}

/**
 * Drawer upload multi-file untuk dashboard: presign terautentikasi,
 * progress + kecepatan per file, retry & cancel per file.
 */
export function ProjectUploadDrawer({
  projectId,
  projectSlug,
  folderPath = "/",
  getToken,
  onUploaded,
}: ProjectUploadDrawerProps) {
  const [open, setOpen] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const xhrMap = useRef(new Map<string, XMLHttpRequest>());
  const abortFlags = useRef(new Map<string, { aborted: boolean }>());

  useEffect(() => {
    // Bersihkan XHR saat drawer ditutup / unmount.
    return () => {
      xhrMap.current.forEach((xhr) => {
        try {
          xhr.abort();
        } catch {
          /* abaikan */
        }
      });
    };
  }, []);

  const updateQueue = useCallback((id: string, patch: Partial<QueueItem>) => {
    setQueue((q) => q.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const uploadOne = useCallback(
    async (file: File, existingId?: string) => {
      const id = existingId ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const token = await getToken();
      if (!token) {
        toast.error("Harus login untuk mengupload ke project.");
        return;
      }
      if (!existingId) {
        setQueue((q) => [
          ...q,
          { id, file, progress: 0, speedMBps: 0, status: "uploading" },
        ]);
      } else {
        updateQueue(id, { progress: 0, speedMBps: 0, status: "uploading", error: undefined });
      }
      const abortFlag = { aborted: false };
      abortFlags.current.set(id, abortFlag);
      try {
        const presign = await projectPresign(token, projectId, {
          filename: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          folderPath,
        });
        let demoDataUrl: string | undefined;
        if (presign.uploadUrl) {
          const startedAt = Date.now();
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhrMap.current.set(id, xhr);
            xhr.open("PUT", presign.uploadUrl);
            xhr.setRequestHeader(
              "Content-Type",
              file.type || "application/octet-stream",
            );
            xhr.upload.onprogress = (e) => {
              if (!e.lengthComputable) return;
              const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.1);
              updateQueue(id, {
                progress: Math.round((e.loaded / e.total) * 100),
                speedMBps: e.loaded / 1024 / 1024 / elapsed,
              });
            };
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) resolve();
              else reject(new Error(`Upload ke storage gagal (HTTP ${xhr.status}).`));
            };
            xhr.onerror = () => reject(new Error("Upload gagal: koneksi bermasalah."));
            xhr.onabort = () => reject(new Error("Upload dibatalkan."));
            xhr.send(file);
          });
        } else {
          // Mode demo: tanpa presigned URL, baca file lokal.
          updateQueue(id, { progress: 50 });
          demoDataUrl = await readFileAsDataURL(file);
          updateQueue(id, { progress: 90 });
        }
        updateQueue(id, { status: "confirming", progress: 100 });
        await projectConfirm(token, projectId, {
          key: presign.key,
          originalName: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          folderPath,
          demoDataUrl,
        });
        updateQueue(id, { status: "done", progress: 100 });
        onUploaded();
      } catch (err) {
        if (abortFlag.aborted) {
          setQueue((q) => q.filter((x) => x.id !== id));
          return;
        }
        updateQueue(id, {
          status: "error",
          error: err instanceof Error ? err.message : "Upload gagal.",
        });
      } finally {
        xhrMap.current.delete(id);
        abortFlags.current.delete(id);
      }
    },
    [getToken, projectId, folderPath, onUploaded, updateQueue],
  );

  const handleFiles = useCallback(
    (files: File[] | FileList) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      setOpen(true);
      void Promise.all(list.map((f) => uploadOne(f)));
    },
    [uploadOne],
  );

  const cancelOne = (id: string) => {
    const flag = abortFlags.current.get(id);
    if (flag) flag.aborted = true;
    const xhr = xhrMap.current.get(id);
    if (xhr) {
      try {
        xhr.abort();
      } catch {
        /* abaikan */
      }
    }
    setQueue((q) => q.filter((x) => x.id !== id));
  };

  const retryOne = (item: QueueItem) => {
    void uploadOne(item.file, item.id);
  };

  const doneCount = queue.filter((q) => q.status === "done").length;
  const errorCount = queue.filter((q) => q.status === "error").length;
  const activeCount = queue.filter(
    (q) => q.status === "uploading" || q.status === "confirming",
  ).length;

  return (
    <div>
      <Button onClick={() => setOpen(true)}>
        <UploadCloud className="h-4 w-4" /> Upload Aset
      </Button>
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

      {open ? (
        <div className="fixed inset-0 z-50" role="dialog" aria-label="Upload aset">
          <button
            aria-label="Tutup drawer upload"
            className="absolute inset-0 cursor-default bg-black/70 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h2 className="font-semibold text-zinc-50">
                  Upload ke {projectSlug}
                </h2>
                <p className="text-xs text-zinc-500">
                  Folder tujuan: <span className="font-mono">{folderPath}</span>
                  {doneCount > 0 ? ` • ${doneCount} selesai` : ""}
                  {errorCount > 0 ? ` • ${errorCount} gagal` : ""}
                  {activeCount > 0 ? ` • ${activeCount} berjalan` : ""}
                </p>
              </div>
              <button
                aria-label="Tutup"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-zinc-800 p-5">
              <button
                onClick={() => inputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-700 px-4 py-8 text-center hover:border-emerald-500"
              >
                <UploadCloud className="mb-2 h-8 w-8 text-emerald-400" />
                <span className="text-sm font-medium text-zinc-100">
                  Klik untuk memilih file
                </span>
                <span className="mt-1 text-xs text-zinc-500">
                  Multi-file didukung. Progress &amp; kecepatan tampil per file.
                </span>
              </button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {queue.length === 0 ? (
                <p className="text-center text-sm text-zinc-500">
                  Belum ada file. Pilih file untuk mulai mengupload.
                </p>
              ) : (
                queue.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 p-3"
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
                      {item.status === "uploading" || item.status === "confirming" ? (
                        <button
                          onClick={() => cancelOne(item.id)}
                          className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                        >
                          Batal
                        </button>
                      ) : null}
                      {item.status === "error" ? (
                        <button
                          onClick={() => retryOne(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                        >
                          <RotateCcw className="h-3 w-3" /> Ulangi
                        </button>
                      ) : null}
                      {item.status === "done" || item.status === "error" ? (
                        <button
                          aria-label="Hapus dari antrean"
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
                    {item.status === "error" && item.error ? (
                      <p className="mt-1.5 text-xs text-red-400">{item.error}</p>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
