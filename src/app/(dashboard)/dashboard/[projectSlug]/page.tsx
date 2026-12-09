"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { findProjectBySlug } from "@/lib/api-client";
import { useAuth } from "@/components/auth/auth-provider";

/** /dashboard/[slug] → redirect ke ringkasan aset project. */
export default function ProjectRedirectPage() {
  const params = useParams();
  const router = useRouter();
  const { getIdToken } = useAuth();
  const [notFound, setNotFound] = useState(false);

  const slug =
    typeof params.projectSlug === "string" ? params.projectSlug : "";

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getIdToken();
        const project = await findProjectBySlug(token, slug);
        if (cancelled) return;
        if (project) {
          router.replace(`/dashboard/${slug}/assets`);
        } else {
          setNotFound(true);
        }
      } catch {
        if (!cancelled) setNotFound(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, getIdToken, router]);

  if (notFound) {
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
    <div className="flex items-center justify-center gap-2 py-20 text-zinc-400">
      <Loader2 className="h-5 w-5 animate-spin" /> Membuka project…
    </div>
  );
}
