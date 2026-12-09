"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { ProjectDoc } from "@/types/firestore";
import { findProjectBySlug, formatBytes } from "@/lib/api-client";
import { useAuth } from "@/components/auth/auth-provider";
import { AssetExplorer } from "@/components/dashboard/asset-explorer";
import { ProjectUploadDrawer } from "@/components/upload/project-upload-drawer";
import { Badge } from "@/components/ui/badge";

export default function ProjectAssetsPage() {
  const params = useParams();
  const { getIdToken } = useAuth();
  const [project, setProject] = useState<ProjectDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [folderPath, setFolderPath] = useState("/");
  const [refreshKey, setRefreshKey] = useState(0);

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
        if (found) setProject(found);
        else setNotFound(true);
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

  const getToken = useCallback(() => getIdToken(), [getIdToken]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin" /> Memuat project…
      </div>
    );
  }

  if (notFound || !project) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="text-xl font-bold text-zinc-50">
          Project &ldquo;{slug}&rdquo; tidak ditemukan
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          Mungkin slug salah, atau project sudah dihapus.
        </p>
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
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-50">{project.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-zinc-400">
            <span className="font-mono text-cyan-300">/cdn/{project.slug}/…</span>
            <Badge variant="zinc">{project.totalAssets ?? 0} aset</Badge>
            <Badge variant="zinc">{formatBytes(project.totalStorageBytes ?? 0)}</Badge>
          </p>
        </div>
        <ProjectUploadDrawer
          projectId={project.id}
          projectSlug={project.slug}
          folderPath={folderPath}
          getToken={getToken}
          onUploaded={() => setRefreshKey((k) => k + 1)}
        />
      </div>

      <AssetExplorer
        project={project}
        getToken={getToken}
        folderPath={folderPath}
        onFolderChange={setFolderPath}
        refreshKey={refreshKey}
      />
    </div>
  );
}
