"use client";

import { useEffect, useState } from "react";
import { Copy, Download, FileArchive, X } from "lucide-react";
import { toast } from "sonner";
import type { AssetDoc } from "@/types/firestore";
import {
  copyText,
  formatBytes,
  formatDateTime,
  withImageParams,
} from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface AssetPreviewModalProps {
  asset: AssetDoc | null;
  projectSlug: string;
  onClose: () => void;
}

type Fmt = "webp" | "avif" | "original";

export function AssetPreviewModal({
  asset,
  projectSlug,
  onClose,
}: AssetPreviewModalProps) {
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState<number | "">("");
  const [quality, setQuality] = useState(80);
  const [fmt, setFmt] = useState<Fmt>("webp");
  const [previewError, setPreviewError] = useState(false);

  useEffect(() => {
    setWidth(800);
    setHeight("");
    setQuality(80);
    setFmt("webp");
    setPreviewError(false);
  }, [asset?.id]);

  useEffect(() => {
    if (!asset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asset, onClose]);

  if (!asset) return null;

  const baseUrl =
    asset.cdnUrl || `/cdn/${projectSlug}/${asset.storageKey}`;
  const isImage = asset.mimeType.startsWith("image/");
  const isVideo = asset.mimeType.startsWith("video/");
  const isAudio = asset.mimeType.startsWith("audio/");
  const isPdf = asset.mimeType === "application/pdf";

  const builtUrl = isImage
    ? withImageParams(baseUrl, {
        w: width,
        h: height === "" ? undefined : height,
        q: quality,
        fmt: fmt === "original" ? undefined : fmt,
      })
    : baseUrl;

  const copyUrl = async () => {
    const ok = await copyText(builtUrl);
    if (ok) toast.success("URL CDN disalin.");
    else toast.error("Gagal menyalin URL.");
  };

  const meta: { label: string; value: string }[] = [
    { label: "Nama file", value: asset.originalName },
    { label: "MIME", value: asset.mimeType },
    { label: "Ukuran", value: formatBytes(asset.size) },
    { label: "Storage key", value: asset.storageKey },
    { label: "Folder", value: asset.folderPath || "/" },
    { label: "Diunggah", value: formatDateTime(asset.createdAt) },
    { label: "ID aset", value: asset.id },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${asset.originalName}`}
    >
      <button
        aria-label="Tutup pratinjau"
        className="absolute inset-0 cursor-default bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl shadow-black/60">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-zinc-50">
              {asset.originalName}
            </h2>
            <p className="mt-0.5 text-sm text-zinc-400">
              {asset.mimeType} • {formatBytes(asset.size)}
            </p>
          </div>
          <button
            aria-label="Tutup"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-5 flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
          {previewError ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <FileArchive className="h-8 w-8 text-zinc-600" />
              <p className="text-sm text-zinc-400">
                Pratinjau tidak bisa dimuat — URL CDN belum live atau mode demo.
              </p>
              <a
                href={builtUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-cyan-300 hover:underline"
              >
                <Download className="h-4 w-4" /> Buka / unduh langsung
              </a>
            </div>
          ) : isImage ? (
            <img
              src={builtUrl}
              alt={asset.originalName}
              className="max-h-[320px] w-full object-contain"
              onError={() => setPreviewError(true)}
            />
          ) : isVideo ? (
            <video
              src={builtUrl}
              controls
              preload="metadata"
              className="max-h-[320px] w-full"
              onError={() => setPreviewError(true)}
            />
          ) : isAudio ? (
            <audio
              src={builtUrl}
              controls
              preload="metadata"
              className="w-full px-4"
              onError={() => setPreviewError(true)}
            />
          ) : isPdf ? (
            <iframe
              src={builtUrl}
              title={asset.originalName}
              className="h-[320px] w-full bg-white"
              onError={() => setPreviewError(true)}
            />
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <FileArchive className="h-8 w-8 text-zinc-600" />
              <p className="text-sm text-zinc-400">
                Tidak ada pratinjau untuk tipe file ini.
              </p>
              <a
                href={builtUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-cyan-300 hover:underline"
              >
                <Download className="h-4 w-4" /> Buka / unduh langsung
              </a>
            </div>
          )}
        </div>

        {isImage ? (
          <div className="mb-5 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
            <h3 className="mb-3 text-sm font-semibold text-zinc-100">
              URL Builder — optimasi on-the-fly
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="preview-w" className="mb-1 block text-xs text-zinc-400">
                  Lebar (w)
                </label>
                <Input
                  id="preview-w"
                  type="number"
                  min={1}
                  max={4000}
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value) || 0)}
                />
              </div>
              <div>
                <label htmlFor="preview-h" className="mb-1 block text-xs text-zinc-400">
                  Tinggi (h, opsional)
                </label>
                <Input
                  id="preview-h"
                  type="number"
                  min={1}
                  max={4000}
                  value={height}
                  placeholder="otomatis"
                  onChange={(e) =>
                    setHeight(e.target.value === "" ? "" : Number(e.target.value) || "")
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <div className="mb-1 flex justify-between text-xs">
                  <label htmlFor="preview-q" className="text-zinc-400">
                    Kualitas (q)
                  </label>
                  <span className="font-mono text-cyan-300">{quality}</span>
                </div>
                <input
                  id="preview-q"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>
              <div className="sm:col-span-2">
                <span className="mb-1 block text-xs text-zinc-400">Format</span>
                <div className="flex gap-2">
                  {(["webp", "avif", "original"] as Fmt[]).map((f) => (
                    <button
                      key={f}
                      onClick={() => setFmt(f)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        fmt === f
                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                          : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                      }`}
                    >
                      {f === "original" ? "Original" : f.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="mb-5">
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">
            URL CDN
          </label>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-zinc-950 px-3 py-2 font-mono text-xs text-cyan-300">
              {builtUrl}
            </code>
            <Button size="sm" variant="secondary" onClick={copyUrl}>
              <Copy className="h-3.5 w-3.5" /> Salin
            </Button>
          </div>
          {isImage ? (
            <p className="mt-1.5 text-xs text-zinc-500">
              Pratinjau di atas memakai URL ini — ubah w/h/q/format dan
              pratinjau ikut berubah.
            </p>
          ) : null}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-zinc-100">Metadata</h3>
          <dl className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
            {meta.map((row) => (
              <div
                key={row.label}
                className="flex gap-3 px-3 py-2 text-sm"
              >
                <dt className="w-28 shrink-0 text-zinc-500">{row.label}</dt>
                <dd className="min-w-0 break-all font-mono text-xs leading-5 text-zinc-200">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
