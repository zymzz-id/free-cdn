"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Image as ImageIcon, Loader2, Scale } from "lucide-react";
import { toast } from "sonner";
import { copyText, loadHistory, withImageParams } from "@/lib/api-client";
import { formatBytes } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

function sampleSvg(label: string, from: string, to: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>` +
    `</linearGradient></defs><rect width="1200" height="750" fill="url(#g)"/>` +
    `<circle cx="900" cy="200" r="120" fill="#ffffff" opacity="0.15"/>` +
    `<circle cx="250" cy="550" r="180" fill="#000000" opacity="0.12"/>` +
    `<text x="600" y="390" font-family="sans-serif" font-size="64" fill="#ffffff" text-anchor="middle">${label}</text>` +
    `<text x="600" y="450" font-family="sans-serif" font-size="26" fill="#ffffff" opacity="0.8" text-anchor="middle">Gambar contoh (SVG placeholder)</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const SAMPLE_IMAGES = [
  {
    label: "Contoh 1 — Gradien Emerald",
    url: sampleSvg("Gradien Emerald", "#10b981", "#06b6d4"),
  },
  {
    label: "Contoh 2 — Gradien Ungu",
    url: sampleSvg("Gradien Ungu", "#7c3aed", "#ec4899"),
  },
];

type Fmt = "webp" | "avif" | "original";

interface SizeInfo {
  originalBytes: number | null;
  optimizedBytes: number | null;
  error: string | null;
}

async function headSize(url: string): Promise<number | null> {
  const res = await fetch(url, { method: "HEAD" });
  if (!res.ok) return null;
  const len = res.headers.get("content-length");
  return len ? Number(len) : null;
}

/**
 * Playground optimasi gambar: susun URL CDN dengan ?w=&h=&q=&fmt= secara
 * live dan bandingkan ukuran ASLI via HEAD request (bukan klaim).
 * Bila URL bukan URL CDN (mis. placeholder SVG / data URI), parameter
 * optimasi tidak berlaku dan itu dijelaskan di UI.
 */
export function OptimizerPlayground() {
  const [historyUrls, setHistoryUrls] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>(SAMPLE_IMAGES[0].url);
  const [customUrl, setCustomUrl] = useState("");
  const [width, setWidth] = useState(800);
  const [quality, setQuality] = useState(80);
  const [fmt, setFmt] = useState<Fmt>("webp");
  const [sizeInfo, setSizeInfo] = useState<SizeInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [previewError, setPreviewError] = useState(false);

  useEffect(() => {
    setHistoryUrls(
      loadHistory()
        .filter((h) => h.mimeType.startsWith("image/"))
        .map((h) => h.cdnUrl),
    );
  }, []);

  const sourceUrl = customUrl.trim() || selected;
  const isCdnUrl = /\/cdn\//.test(sourceUrl);
  const isDataUri = sourceUrl.startsWith("data:");

  const builtUrl = useMemo(() => {
    if (!isCdnUrl) return sourceUrl;
    return withImageParams(sourceUrl, {
      w: width,
      q: quality,
      fmt: fmt === "original" ? undefined : fmt,
    });
  }, [sourceUrl, isCdnUrl, width, quality, fmt]);

  useEffect(() => {
    setSizeInfo(null);
    setPreviewError(false);
  }, [builtUrl]);

  const checkSizes = async () => {
    if (isDataUri) {
      setSizeInfo({
        originalBytes: null,
        optimizedBytes: null,
        error: "Placeholder lokal (data URI) — bukan file CDN, tidak ada ukuran server untuk dibandingkan.",
      });
      return;
    }
    setChecking(true);
    try {
      const [original, optimized] = await Promise.all([
        headSize(sourceUrl),
        isCdnUrl ? headSize(builtUrl) : Promise.resolve(null),
      ]);
      if (original === null && optimized === null) {
        setSizeInfo({
          originalBytes: null,
          optimizedBytes: null,
          error:
            "Server tidak mengembalikan content-length (URL belum live / mode demo). Ukuran tidak bisa dipastikan.",
        });
      } else {
        setSizeInfo({ originalBytes: original, optimizedBytes: optimized, error: null });
      }
    } catch {
      setSizeInfo({
        originalBytes: null,
        optimizedBytes: null,
        error: "Gagal menghubungi server untuk memeriksa ukuran (URL belum live / mode demo).",
      });
    } finally {
      setChecking(false);
    }
  };

  const copyBuiltUrl = async () => {
    const ok = await copyText(builtUrl);
    if (ok) toast.success("URL CDN hasil optimasi disalin.");
    else toast.error("Gagal menyalin URL.");
  };

  const savings =
    sizeInfo?.originalBytes !== null &&
    sizeInfo?.originalBytes !== undefined &&
    sizeInfo?.optimizedBytes !== null &&
    sizeInfo?.optimizedBytes !== undefined &&
    sizeInfo.originalBytes > 0
      ? Math.round(
          (1 - sizeInfo.optimizedBytes / sizeInfo.originalBytes) * 100,
        )
      : null;

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
      <div className="mb-1 flex items-center gap-2">
        <Scale className="h-5 w-5 text-cyan-400" />
        <h3 className="text-lg font-semibold text-zinc-50">
          Optimizer Playground
        </h3>
        <Badge variant="cyan">Live URL Builder</Badge>
      </div>
      <p className="mb-5 text-sm text-zinc-400">
        Pilih gambar, atur lebar / kualitas / format — URL CDN tersusun
        langsung dan bisa dicoba. Ukuran file di bawah berasal dari HEAD
        request nyata, bukan perkiraan.
      </p>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label htmlFor="playground-source" className="mb-1.5 block text-sm font-medium text-zinc-300">
              Gambar
            </label>
            <select
              id="playground-source"
              value={customUrl ? "__custom" : selected}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__custom") return;
                setCustomUrl("");
                setSelected(v);
              }}
              className="h-10 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              {SAMPLE_IMAGES.map((s) => (
                <option key={s.label} value={s.url}>
                  {s.label}
                </option>
              ))}
              {historyUrls.map((u) => (
                <option key={u} value={u}>
                  Riwayat upload: {u.slice(0, 48)}…
                </option>
              ))}
              <option value="__custom">URL kustom…</option>
            </select>
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://…/cdn/public/contoh.png (opsional)"
              className="mt-2 h-10 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <label htmlFor="playground-w" className="font-medium text-zinc-300">Lebar (w)</label>
              <span className="font-mono text-cyan-300">{width}px</span>
            </div>
            <input
              id="playground-w"
              type="range"
              min={100}
              max={1200}
              step={50}
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
            <div className="flex justify-between text-xs text-zinc-500">
              <span>100</span>
              <span>1200</span>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <label htmlFor="playground-q" className="font-medium text-zinc-300">Kualitas (q)</label>
              <span className="font-mono text-cyan-300">{quality}</span>
            </div>
            <input
              id="playground-q"
              type="range"
              min={10}
              max={100}
              step={5}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
            <div className="flex justify-between text-xs text-zinc-500">
              <span>10</span>
              <span>100</span>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-zinc-300">Format</span>
            <div className="flex gap-2">
              {(["webp", "avif", "original"] as Fmt[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFmt(f)}
                  className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                    fmt === f
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  {f === "original" ? "Original" : f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Badge variant="zinc">w={width}</Badge>
            <Badge variant="zinc">q={quality}</Badge>
            <Badge variant="zinc">fmt={fmt}</Badge>
            {!isCdnUrl ? (
              <Badge variant="amber">bukan URL CDN — param tidak berlaku</Badge>
            ) : null}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex h-56 items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
            {previewError ? (
              <div className="flex flex-col items-center gap-2 px-4 text-center">
                <ImageIcon className="h-8 w-8 text-zinc-600" />
                <p className="text-xs text-zinc-500">
                  Pratinjau gagal dimuat — URL belum live atau mode demo.
                </p>
              </div>
            ) : (
              <img
                src={builtUrl}
                alt="Pratinjau hasil optimasi"
                className="h-full w-full object-contain"
                onError={() => setPreviewError(true)}
              />
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              URL CDN hasil optimasi
            </label>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg bg-zinc-950 px-3 py-2 font-mono text-xs text-cyan-300">
                {builtUrl}
              </code>
              <Button size="sm" variant="secondary" onClick={copyBuiltUrl}>
                <Copy className="h-3.5 w-3.5" /> Salin
              </Button>
            </div>
          </div>

          <Button
            variant="outline"
            onClick={checkSizes}
            disabled={checking}
            className="w-full"
          >
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Scale className="h-4 w-4" />
            )}
            Periksa ukuran asli (HEAD request)
          </Button>

          {sizeInfo ? (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm">
              {sizeInfo.error ? (
                <p className="text-amber-300">{sizeInfo.error}</p>
              ) : (
                <div className="space-y-1 text-zinc-300">
                  <p>
                    Ukuran asli:{" "}
                    <span className="font-mono text-zinc-100">
                      {sizeInfo.originalBytes !== null
                        ? formatBytes(sizeInfo.originalBytes)
                        : "tidak diketahui server"}
                    </span>
                  </p>
                  <p>
                    Ukuran hasil optimasi:{" "}
                    <span className="font-mono text-zinc-100">
                      {sizeInfo.optimizedBytes !== null
                        ? formatBytes(sizeInfo.optimizedBytes)
                        : "tidak diketahui server"}
                    </span>
                  </p>
                  {savings !== null ? (
                    <p className="text-emerald-300">
                      Lebih kecil {savings}% dari aslinya (berdasarkan HEAD
                      request nyata).
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-zinc-500">
              Belum ada pengukuran ukuran. Klik tombol di atas untuk mengambil
              ukuran asli dari server — tanpa itu kami tidak mengklaim angka
              penghematan apa pun.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
