"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Gauge, HardDrive, Loader2, MousePointerClick } from "lucide-react";
import type { ProjectDoc } from "@/types/firestore";
import {
  findProjectBySlug,
  formatBytes,
  getMetrics,
  type MetricsData,
} from "@/lib/api-client";
import { useAuth } from "@/components/auth/auth-provider";
import { AnalyticsCharts } from "@/components/dashboard/analytics-charts";

export default function ProjectAnalyticsPage() {
  const params = useParams();
  const { getIdToken } = useAuth();
  const [project, setProject] = useState<ProjectDoc | null>(null);
  const [metrics, setMetrics] = useState<MetricsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const slug =
    typeof params.projectSlug === "string" ? params.projectSlug : "";

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const token = await getIdToken();
        const found = await findProjectBySlug(token, slug);
        if (cancelled) return;
        if (!found) {
          setNotFound(true);
          return;
        }
        setProject(found);
        const m = await getMetrics(token, found.id);
        if (!cancelled) setMetrics(m);
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, getIdToken]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin" /> Memuat analitik…
      </div>
    );
  }

  if (notFound || !project) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="text-xl font-bold text-zinc-50">
          Project &ldquo;{slug}&rdquo; tidak ditemukan
        </h1>
        <Link
          href="/dashboard"
          className="mt-5 inline-block rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950"
        >
          Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  const hitRatio =
    metrics?.cacheHitRatio !== null && metrics?.cacheHitRatio !== undefined
      ? `${Math.round(metrics.cacheHitRatio * 100)}%`
      : "—";

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-bold text-zinc-50">
        Analitik — {project.name}
      </h1>
      <p className="mb-6 mt-1 text-sm text-zinc-400">
        Pemakaian CDN project{" "}
        <span className="font-mono text-cyan-300">/cdn/{project.slug}/…</span>
      </p>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <HardDrive className="h-4 w-4 text-emerald-400" /> Total Bandwidth
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-50">
            {metrics ? formatBytes(metrics.totalBandwidthBytes) : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Akumulasi dari data harian yang tersedia.
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <MousePointerClick className="h-4 w-4 text-cyan-400" /> Total Request
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-50">
            {metrics ? metrics.totalRequests.toLocaleString("id-ID") : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Request ke aset project ini.
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <Gauge className="h-4 w-4 text-emerald-400" /> Cache Hit Ratio
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-50">{hitRatio}</p>
          <p className="mt-1 text-xs text-zinc-500">
            Persentase request yang terlayani dari cache.
          </p>
        </div>
      </div>

      <AnalyticsCharts data={metrics} loading={false} />
    </div>
  );
}
