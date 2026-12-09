"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Image as ImageIcon, LayoutDashboard, LogIn, LogOut } from "lucide-react";
import { AuthProvider, useAuth } from "@/components/auth/auth-provider";
import { LoginModal } from "@/components/auth/login-modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fetchHealth } from "@/lib/api-client";

function Navbar() {
  const { user, logout } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [demoMode, setDemoMode] = useState<boolean | null>(null);

  useEffect(() => {
    fetchHealth()
      .then((h) => setDemoMode(h.demoMode))
      .catch(() => setDemoMode(true));
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800 bg-[#09090b]/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-zinc-950">
            <ImageIcon className="h-5 w-5" />
          </span>
          <span className="text-lg font-bold tracking-tight text-zinc-50">
            Free<span className="text-emerald-400">CDN</span>
          </span>
          <Badge variant="emerald" className="hidden sm:inline-flex">
            100% Gratis
          </Badge>
        </Link>

        <nav className="ml-6 hidden items-center gap-5 text-sm text-zinc-400 md:flex">
          <a href="#fitur" className="hover:text-zinc-100">Fitur</a>
          <a href="#playground" className="hover:text-zinc-100">Playground</a>
          <a href="#cara-kerja" className="hover:text-zinc-100">Cara Kerja</a>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {demoMode === null ? null : demoMode ? (
            <Badge variant="amber">Mode Demo</Badge>
          ) : (
            <Badge variant="emerald">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Edge Online
            </Badge>
          )}
          {user ? (
            <>
              <span className="hidden max-w-[160px] truncate text-sm text-zinc-300 sm:block">
                {user.name ?? user.email ?? "Pengguna"}
                {user.isDemo ? " (Demo)" : ""}
              </span>
              <Link href="/dashboard">
                <Button size="sm">
                  <LayoutDashboard className="h-4 w-4" /> Masuk Dashboard
                </Button>
              </Link>
              <button
                aria-label="Keluar"
                onClick={() => void logout()}
                className="rounded-lg border border-zinc-700 p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <Button size="sm" onClick={() => setLoginOpen(true)}>
              <LogIn className="h-4 w-4" /> Login
            </Button>
          )}
        </div>
      </div>
      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
    </header>
  );
}

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <Navbar />
      <main>{children}</main>
    </AuthProvider>
  );
}
