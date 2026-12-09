"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Loader2 } from "lucide-react";
import type { MetricsData } from "@/lib/api-client";
import { formatBytes } from "@/lib/api-client";

export interface AnalyticsChartsProps {
  data: MetricsData | null;
  loading: boolean;
}

function shortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5) : iso;
}

/**
 * Grafik analitik project. Menerima data metrik sebagai props — bila
 * belum ada data nyata, tampilkan pesan kosong. TIDAK PERNAH memakai
 * data palsu yang diklaim nyata.
 */
export function AnalyticsCharts({ data, loading }: AnalyticsChartsProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 py-16 text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin" /> Memuat metrik…
      </div>
    );
  }

  const hasBandwidth = (data?.bandwidthDaily.length ?? 0) > 0;
  const hasCache = (data?.cacheDaily.length ?? 0) > 0;

  if (!hasBandwidth && !hasCache) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
        <BarChart3 className="mx-auto mb-3 h-10 w-10 text-zinc-700" />
        <p className="font-medium text-zinc-300">Belum ada data — upload aset dulu</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">
          Grafik bandwidth dan cache akan muncul setelah aset di project ini
          mulai diakses lewat CDN. Tidak ada angka contoh yang ditampilkan
          di sini.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h3 className="mb-1 font-semibold text-zinc-50">Bandwidth harian</h3>
        <p className="mb-4 text-xs text-zinc-500">
          Total byte yang disajikan CDN per hari.
        </p>
        {hasBandwidth ? (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data?.bandwidthDaily ?? []}
                margin={{ top: 5, right: 10, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis
                  dataKey="date"
                  tickFormatter={shortDate}
                  stroke="#71717a"
                  fontSize={12}
                />
                <YAxis
                  stroke="#71717a"
                  fontSize={12}
                  tickFormatter={(v: number) => formatBytes(v)}
                  width={70}
                />
                <Tooltip
                  formatter={(value) => [
                    typeof value === "number" ? formatBytes(value) : String(value),
                    "Bandwidth",
                  ]}
                  labelFormatter={(label) => `Tanggal ${label}`}
                  contentStyle={{
                    backgroundColor: "#18181b",
                    border: "1px solid #3f3f46",
                    borderRadius: 8,
                    color: "#fafafa",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="bytes"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.2}
                  name="Bandwidth"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-zinc-500">
            Belum ada data bandwidth.
          </p>
        )}
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h3 className="mb-1 font-semibold text-zinc-50">Cache hit vs miss</h3>
        <p className="mb-4 text-xs text-zinc-500">
          Request yang terlayani dari cache (hit) vs yang harus ke origin (miss).
        </p>
        {hasCache ? (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data?.cacheDaily ?? []}
                margin={{ top: 5, right: 10, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis
                  dataKey="date"
                  tickFormatter={shortDate}
                  stroke="#71717a"
                  fontSize={12}
                />
                <YAxis stroke="#71717a" fontSize={12} allowDecimals={false} />
                <Tooltip
                  labelFormatter={(label) => `Tanggal ${label}`}
                  contentStyle={{
                    backgroundColor: "#18181b",
                    border: "1px solid #3f3f46",
                    borderRadius: 8,
                    color: "#fafafa",
                  }}
                />
                <Legend />
                <Bar dataKey="hits" fill="#10b981" name="Cache hit" />
                <Bar dataKey="misses" fill="#06b6d4" name="Cache miss" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-zinc-500">
            Belum ada data cache.
          </p>
        )}
      </div>
    </div>
  );
}
