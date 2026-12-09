"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Folder,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Search,
  Settings,
} from "lucide-react";
import type { ProjectDoc } from "@/types/firestore";
import { listProjects } from "@/lib/api-client";
import { AuthProvider, useAuth } from "@/components/auth/auth-provider";
import { LoginModal } from "@/components/auth/login-modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

function DashboardShell({ children }: { children: ReactNode }) {
  const { user, loading, getIdToken, logout, isDemo } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectDoc[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [query, setQuery] = useState("");
  const params = useParams();
  const pathname = usePathname();
  const router = useRouter();

  const currentSlug =
    typeof params.projectSlug === "string" ? params.projectSlug : "";

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      setProjectsLoading(true);
      try {
        const token = await getIdToken();
        const list = await listProjects(token);
        if (!cancelled) setProjects(list);
      } catch {
        if (!cancelled) setProjects([]);
      } finally {
        if (!cancelled) setProjectsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, getIdToken]);

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
    );
  }, [projects, query]);

  const goToFirstMatch = () => {
    if (filteredProjects.length > 0) {
      router.push(`/dashboard/${filteredProjects[0].slug}/assets`);
      setQuery("");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin" /> Memeriksa sesi…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500 text-zinc-950">
            <LayoutDashboard className="h-6 w-6" />
          </span>
          <h1 className="text-xl font-bold text-zinc-50">
            Dashboard memerlukan login
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Masuk dengan Google / GitHub untuk mengelola project, aset, dan
            API key — atau jelajahi dashboard sebagai Demo (data contoh lokal).
          </p>
          <Button
            className="mt-6 w-full"
            size="lg"
            onClick={() => setLoginOpen(true)}
          >
            <LogIn className="h-4 w-4" /> Masuk / Daftar
          </Button>
          <Link
            href="/"
            className="mt-3 inline-block text-sm text-zinc-400 hover:text-zinc-200"
          >
            ← Kembali ke beranda
          </Link>
        </div>
        <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
      </div>
    );
  }

  const nav = currentSlug
    ? [
        {
          href: "/dashboard",
          label: "Semua Project",
          icon: LayoutDashboard,
          active: pathname === "/dashboard",
        },
        {
          href: `/dashboard/${currentSlug}/assets`,
          label: "Aset",
          icon: Folder,
          active: pathname.endsWith("/assets"),
        },
        {
          href: `/dashboard/${currentSlug}/analytics`,
          label: "Analitik",
          icon: BarChart3,
          active: pathname.endsWith("/analytics"),
        },
        {
          href: `/dashboard/${currentSlug}/settings`,
          label: "Pengaturan",
          icon: Settings,
          active: pathname.endsWith("/settings"),
        },
      ]
    : [
        {
          href: "/dashboard",
          label: "Semua Project",
          icon: LayoutDashboard,
          active: pathname === "/dashboard",
        },
      ];

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-64 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/60">
        <Link href="/" className="flex items-center gap-2 px-5 pb-2 pt-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-zinc-950">
            <ImageIcon className="h-4 w-4" />
          </span>
          <span className="text-base font-bold text-zinc-50">
            Free<span className="text-emerald-400">CDN</span>
          </span>
          {isDemo ? <Badge variant="amber">Demo</Badge> : null}
        </Link>

        <div className="px-4 pb-2 pt-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") goToFirstMatch();
              }}
              placeholder="Cari project… (Enter)"
              className="pl-9"
            />
          </div>
        </div>

        <nav className="space-y-1 px-3 py-2">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                item.active
                  ? "bg-emerald-500/10 font-medium text-emerald-300"
                  : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="mt-2 border-t border-zinc-800 px-3 py-3">
          <p className="px-2 pb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
            Project
          </p>
          {projectsLoading ? (
            <p className="flex items-center gap-2 px-2 py-1 text-sm text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Memuat…
            </p>
          ) : filteredProjects.length === 0 ? (
            <p className="px-2 py-1 text-sm text-zinc-500">
              {query ? "Tidak ada project yang cocok." : "Belum ada project."}
            </p>
          ) : (
            <div className="max-h-[40vh] space-y-1 overflow-y-auto">
              {filteredProjects.map((p) => (
                <Link
                  key={p.id}
                  href={`/dashboard/${p.slug}/assets`}
                  className={`block rounded-lg px-3 py-2 text-sm transition-colors ${
                    p.slug === currentSlug
                      ? "bg-zinc-800 font-medium text-zinc-50"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  }`}
                >
                  <span className="block truncate">{p.name}</span>
                  <span className="block truncate font-mono text-xs text-zinc-500">
                    /cdn/{p.slug}/…
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="mt-auto border-t border-zinc-800 p-4">
          <p className="truncate text-sm text-zinc-300">
            {user.name ?? user.email ?? "Pengguna"}
          </p>
          <p className="truncate font-mono text-xs text-zinc-500">
            {user.email ?? user.uid}
            {isDemo ? " • akun demo lokal" : ""}
          </p>
          <button
            onClick={() => void logout()}
            className="mt-3 inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-100"
          >
            <LogOut className="h-4 w-4" /> Keluar
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-6 py-8">{children}</main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShell>{children}</DashboardShell>
    </AuthProvider>
  );
}
