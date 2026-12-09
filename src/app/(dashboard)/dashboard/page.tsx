"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Folder,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Plus,
} from "lucide-react";
import type { ProjectDoc } from "@/types/firestore";
import { formatBytes, listProjects } from "@/lib/api-client";
import { useAuth } from "@/components/auth/auth-provider";
import { CreateProjectModal } from "@/components/dashboard/create-project-modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function DashboardOverviewPage() {
  const { getIdToken, isDemo } = useAuth();
  const [projects, setProjects] = useState<ProjectDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getIdToken();
      setProjects(await listProjects(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat project.");
    } finally {
      setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalAssets = projects.reduce((s, p) => s + (p.totalAssets ?? 0), 0);
  const totalBytes = projects.reduce(
    (s, p) => s + (p.totalStorageBytes ?? 0),
    0,
  );

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-50">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Ringkasan semua project dan pemakaian CDN kamu.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> Buat Project
        </Button>
      </div>

      {isDemo ? (
        <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <span className="font-semibold">MODE DEMO</span> — kamu masuk
          sebagai Demo User. Project &amp; aset di bawah ini adalah{" "}
          <span className="font-semibold">data contoh lokal</span> yang
          tersimpan di browser, bukan data asli.
        </div>
      ) : null}

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <Folder className="h-4 w-4 text-emerald-400" /> Total Project
          </div>
          <p className="mt-2 text-3xl font-bold text-zinc-50">
            {loading ? "—" : projects.length}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <ImageIcon className="h-4 w-4 text-cyan-400" /> Total Aset
          </div>
          <p className="mt-2 text-3xl font-bold text-zinc-50">
            {loading ? "—" : totalAssets}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <HardDrive className="h-4 w-4 text-emerald-400" /> Total Storage
          </div>
          <p className="mt-2 text-3xl font-bold text-zinc-50">
            {loading ? "—" : formatBytes(totalBytes)}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin" /> Memuat project…
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}{" "}
          <button onClick={() => void load()} className="underline">
            Coba lagi
          </button>
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 px-6 py-14 text-center">
          <Folder className="mx-auto mb-3 h-10 w-10 text-zinc-700" />
          <p className="font-medium text-zinc-300">Belum ada project.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">
            Buat project pertama untuk mulai mengorganisasi aset, mengatur
            allowed origins, dan memakai API key.
          </p>
          <Button className="mt-5" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Buat Project Pertama
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {projects.map((p) => (
            <Link
              key={p.id}
              href={`/dashboard/${p.slug}/assets`}
              className="group rounded-xl border border-zinc-800 bg-zinc-900 p-5 transition-colors hover:border-emerald-500/50"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold text-zinc-50 group-hover:text-emerald-300">
                    {p.name}
                  </h2>
                  <p className="mt-0.5 truncate font-mono text-xs text-cyan-300">
                    /cdn/{p.slug}/…
                  </p>
                </div>
                <Badge variant="zinc">{p.totalAssets ?? 0} aset</Badge>
              </div>
              <p className="mt-3 text-xs text-zinc-500">
                Storage {formatBytes(p.totalStorageBytes ?? 0)}
                {p.allowedOrigins?.includes("*")
                  ? " • Origin: semua (*)"
                  : p.allowedOrigins?.length
                    ? ` • Origin: ${p.allowedOrigins.length} dibatasi`
                    : ""}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Dibuat{" "}
                {new Date(p.createdAt).toLocaleDateString("id-ID", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
            </Link>
          ))}
        </div>
      )}

      <CreateProjectModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(project) => {
          setProjects((prev) => [project, ...prev]);
        }}
      />
    </div>
  );
}
