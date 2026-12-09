"use client";

import { useState } from "react";
import { Github, Loader2, UserRound } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/components/auth/auth-provider";

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.29a12 12 0 0 0 0 10.76l3.98-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.6 4.58 1.8l3.44-3.44A11.97 11.97 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.1C6.22 6.87 8.87 4.76 12 4.76z"
      />
    </svg>
  );
}

export interface LoginModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LoginModal({ open, onOpenChange }: LoginModalProps) {
  const { loginGoogle, loginGitHub, loginDemo, firebaseConfigured } = useAuth();
  const [busy, setBusy] = useState<"google" | "github" | null>(null);

  const handleGoogle = async () => {
    setBusy("google");
    try {
      await loginGoogle();
    } finally {
      setBusy(null);
    }
  };

  const handleGitHub = async () => {
    setBusy("github");
    try {
      await loginGitHub();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Masuk ke FreeCDN"
      description="Satu akun untuk semua project, API key, dan analitik kamu."
    >
      <div className="space-y-3">
        {!firebaseConfigured ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-200">
            <span className="font-medium">MODE DEMO — Firebase belum dikonfigurasi.</span>{" "}
            Tombol Google / GitHub di bawah tidak akan login sungguhan sampai
            NEXT_PUBLIC_FIREBASE_* diisi. Kamu tetap bisa menjelajahi dashboard
            dengan tombol &ldquo;Masuk sebagai Demo&rdquo;.
          </div>
        ) : null}

        <Button
          variant="secondary"
          className="w-full"
          size="lg"
          onClick={handleGoogle}
          disabled={busy !== null}
        >
          {busy === "google" ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <GoogleIcon />
          )}
          Lanjutkan dengan Google
        </Button>

        <Button
          variant="secondary"
          className="w-full"
          size="lg"
          onClick={handleGitHub}
          disabled={busy !== null}
        >
          {busy === "github" ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Github className="h-5 w-5" />
          )}
          Lanjutkan dengan GitHub
        </Button>

        <div className="relative py-1 text-center">
          <div className="absolute inset-x-0 top-1/2 h-px bg-zinc-800" />
          <span className="relative bg-zinc-900 px-2 text-xs text-zinc-500">
            atau
          </span>
        </div>

        <Button
          variant="outline"
          className="w-full"
          size="lg"
          onClick={() => {
            loginDemo();
            onOpenChange(false);
          }}
        >
          <UserRound className="h-5 w-5 text-cyan-400" />
          Masuk sebagai Demo
          <Badge variant="cyan" className="ml-1">
            tanpa akun
          </Badge>
        </Button>

        <p className="pt-1 text-center text-xs leading-relaxed text-zinc-500">
          Dengan masuk kamu menyetujui penggunaan platform ini untuk menyimpan
          asetmu. Mode demo menyimpan data contoh hanya di browser ini.
        </p>
      </div>
    </Dialog>
  );
}
