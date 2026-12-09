"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Globe, Loader2, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { ProjectDoc } from "@/types/firestore";
import {
  deleteProject,
  findProjectBySlug,
  purgeCache,
  updateProject,
} from "@/lib/api-client";
import { useAuth } from "@/components/auth/auth-provider";
import { ApiKeyManager } from "@/components/dashboard/api-key-manager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ProjectSettingsPage() {
  const params = useParams();
  const router = useRouter();
  const { getIdToken } = useAuth();
  const [project, setProject] = useState<ProjectDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [origins, setOrigins] = useState<string[]>([]);
  const [newOrigin, setNewOrigin] = useState("");
  const [savingOrigins, setSavingOrigins] = useState(false);
  const [purging, setPurging] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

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
        setOrigins(found.allowedOrigins ?? ["*"]);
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

  const addOrigin = () => {
    const value = newOrigin.trim();
    if (!value) return;
    if (origins.includes(value)) {
      toast.error("Origin itu sudah ada di daftar.");
      return;
    }
    if (value === "*") {
      setOrigins(["*"]);
    } else {
      setOrigins((prev) => prev.filter((o) => o !== "*").concat(value));
    }
    setNewOrigin("");
  };

  const saveOrigins = async () => {
    if (!project) return;
    setSavingOrigins(true);
    try {
      const token = await getIdToken();
      const updated = await updateProject(token, project.id, {
        allowedOrigins: origins.length > 0 ? origins : ["*"],
      });
      setProject(updated);
      setOrigins(updated.allowedOrigins ?? ["*"]);
      toast.success("Allowed origins disimpan.");
    } catch (err) {
      toast.error("Gagal menyimpan allowed origins.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingOrigins(false);
    }
  };

  const handlePurge = async () => {
    if (!project) return;
    setPurging(true);
    try {
      const token = await getIdToken();
      const result = await purgeCache(token, project.id);
      toast.success(result.message ?? "Cache project berhasil di-purge.");
    } catch (err) {
      toast.error("Gagal purge cache.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPurging(false);
    }
  };

  const handleDelete = async () => {
    if (!project || deleteConfirm !== project.slug) return;
    setDeleting(true);
    try {
      const token = await getIdToken();
      await deleteProject(token, project.id);
      toast.success(`Project "${project.name}" dihapus.`);
      router.push("/dashboard");
    } catch (err) {
      toast.error("Gagal menghapus project.", {
        description: err instanceof Error ? err.message : undefined,
      });
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin" /> Memuat pengaturan…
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

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-50">
          Pengaturan — {project.name}
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          <span className="font-mono text-cyan-300">/cdn/{project.slug}/…</span>
        </p>
      </div>

      {/* Allowed origins */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-zinc-50">
          <Globe className="h-5 w-5 text-emerald-400" /> Allowed Origins
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          Origin yang boleh hotlink aset project ini. Hanya{" "}
          <code className="font-mono text-zinc-300">*</code> berarti semua
          origin diizinkan.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {origins.map((o) => (
            <span
              key={o}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1 font-mono text-xs text-zinc-200"
            >
              {o}
              <button
                aria-label={`Hapus origin ${o}`}
                onClick={() => setOrigins((prev) => prev.filter((x) => x !== o))}
                className="text-zinc-500 hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {origins.length === 0 ? (
            <span className="text-sm text-zinc-500">
              Daftar kosong — akan disimpan sebagai * (izinkan semua).
            </span>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Input
            value={newOrigin}
            onChange={(e) => setNewOrigin(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addOrigin();
            }}
            placeholder="https://contoh.com"
            className="min-w-[220px] flex-1 font-mono text-xs"
          />
          <Button variant="secondary" onClick={addOrigin} disabled={!newOrigin.trim()}>
            Tambah Origin
          </Button>
          <Button
            variant="outline"
            onClick={() => setOrigins(["*"])}
          >
            Izinkan Semua (*)
          </Button>
          <Button onClick={saveOrigins} disabled={savingOrigins}>
            {savingOrigins ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Simpan
          </Button>
        </div>
      </section>

      {/* API keys */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="font-semibold text-zinc-50">API Keys</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Key untuk upload programatik dari server / CI. Secret lengkap hanya
          ditampilkan sekali saat dibuat.
        </p>
        <div className="mt-4">
          <ApiKeyManager
            projectId={project.id}
            getToken={() => getIdToken()}
          />
        </div>
      </section>

      {/* Purge */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="font-semibold text-zinc-50">Cache</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Bersihkan cache CDN untuk project ini — berguna setelah mengganti
          aset dengan nama file yang sama.
        </p>
        <Button
          variant="outline"
          className="mt-4"
          onClick={handlePurge}
          disabled={purging}
        >
          {purging ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Purge Cache Project
        </Button>
      </section>

      {/* Danger zone */}
      <section className="rounded-xl border border-red-500/40 bg-red-500/5 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-red-300">
          <Trash2 className="h-5 w-5" /> Danger Zone
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          Menghapus project akan menghapus semua aset, API key, dan metriknya.
          Tindakan ini tidak bisa dibatalkan. Ketik ulang slug project untuk
          mengonfirmasi.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Input
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder={project.slug}
            className="min-w-[220px] flex-1 font-mono text-sm"
          />
          <Button
            variant="danger"
            onClick={handleDelete}
            disabled={deleteConfirm !== project.slug || deleting}
          >
            {deleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            Hapus Project Permanen
          </Button>
        </div>
      </section>
    </div>
  );
}
