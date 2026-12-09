"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { ProjectDoc } from "@/types/firestore";
import {
  createProject,
  slugifyClient,
  validateSlug,
} from "@/lib/api-client";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { useAuth } from "@/components/auth/auth-provider";

export interface CreateProjectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (project: ProjectDoc) => void;
}

export function CreateProjectModal({
  open,
  onOpenChange,
  onCreated,
}: CreateProjectModalProps) {
  const { getIdToken } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [origins, setOrigins] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const slugError = slug ? validateSlug(slug) : null;
  const canSubmit = name.trim().length > 0 && slug.length > 0 && !slugError;

  const reset = () => {
    setName("");
    setSlug("");
    setSlugTouched(false);
    setOrigins("");
  };

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) setSlug(slugifyClient(value));
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const token = await getIdToken();
      const allowedOrigins = origins
        .split(/[,\n]+/)
        .map((o) => o.trim())
        .filter(Boolean);
      const project = await createProject(token, {
        name: name.trim(),
        slug,
        allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : undefined,
      });
      toast.success(`Project "${project.name}" dibuat.`);
      reset();
      onOpenChange(false);
      onCreated(project);
    } catch (err) {
      toast.error("Gagal membuat project.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
      title="Buat Project Baru"
      description="Project mengelompokkan aset, API key, dan analitik di bawah satu slug CDN: /cdn/<slug>/…"
    >
      <div className="space-y-4">
        <div>
          <label htmlFor="project-name" className="mb-1.5 block text-sm font-medium text-zinc-300">
            Nama project
          </label>
          <Input
            id="project-name"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="mis. Website Portfolio"
            autoFocus
          />
        </div>

        <div>
          <label htmlFor="project-slug" className="mb-1.5 block text-sm font-medium text-zinc-300">
            Slug
          </label>
          <Input
            id="project-slug"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(slugifyClient(e.target.value));
            }}
            placeholder="website-portfolio"
            className="font-mono"
          />
          {slug ? (
            <p className={`mt-1.5 text-xs ${slugError ? "text-red-400" : "text-zinc-500"}`}>
              {slugError ?? (
                <>
                  URL CDN project:{" "}
                  <span className="font-mono text-cyan-300">/cdn/{slug}/…</span>
                </>
              )}
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-zinc-500">
              Slug terisi otomatis dari nama — 3–40 karakter, huruf kecil,
              angka, dan strip. Slug reserved (api, cdn, admin, …) tidak bisa
              dipakai.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="project-origins" className="mb-1.5 block text-sm font-medium text-zinc-300">
            Allowed origins <span className="font-normal text-zinc-500">(opsional)</span>
          </label>
          <Textarea
            id="project-origins"
            value={origins}
            onChange={(e) => setOrigins(e.target.value)}
            placeholder={"https://contoh.com, https://app.contoh.com\n(kosongkan = izinkan semua *)"}
            rows={2}
            className="font-mono text-xs"
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            Origin yang boleh hotlink aset project ini. Pisahkan dengan koma.
            Kosongkan untuk mengizinkan semua origin (*).
          </p>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || submitting}>
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : null}
            Buat Project
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
