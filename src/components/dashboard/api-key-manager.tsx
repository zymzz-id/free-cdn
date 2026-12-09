"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Copy, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { ApiKeyDoc } from "@/types/firestore";
import { copyText, createKey, listKeys, revokeKey } from "@/lib/api-client";
import { formatDateTime } from "@/lib/api-client";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface ApiKeyManagerProps {
  projectId: string;
  getToken: () => Promise<string | null>;
}

export function ApiKeyManager({ projectId, getToken }: ApiKeyManagerProps) {
  const [keys, setKeys] = useState<ApiKeyDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [rawKeyName, setRawKeyName] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState<ApiKeyDoc | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      setKeys(await listKeys(token, projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat API key.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) {
      toast.error("Beri nama untuk key ini, mis. \"CI Deploy\".");
      return;
    }
    setCreating(true);
    try {
      const token = await getToken();
      const result = await createKey(token, projectId, name);
      setRawKey(result.rawKey);
      setRawKeyName(name);
      setNewName("");
      await load();
    } catch (err) {
      toast.error("Gagal membuat API key.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async () => {
    if (!confirmRevoke) return;
    setRevoking(true);
    try {
      const token = await getToken();
      await revokeKey(token, projectId, confirmRevoke.id);
      toast.success(`Key "${confirmRevoke.name}" dicabut.`);
      setConfirmRevoke(null);
      await load();
    } catch (err) {
      toast.error("Gagal mencabut key.", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRevoking(false);
    }
  };

  const copyRawKey = async () => {
    if (!rawKey) return;
    const ok = await copyText(rawKey);
    if (ok) toast.success("API key disalin.");
    else toast.error("Gagal menyalin key.");
  };

  const copySnippet = async (text: string) => {
    const ok = await copyText(text);
    if (ok) toast.success("Snippet disalin.");
    else toast.error("Gagal menyalin snippet.");
  };

  const base = origin || "https://app-kamu.example";
  const curlSnippet = [
    `curl -X POST ${base}/api/projects/${projectId}/upload/presign \\`,
    `  -H "Authorization: Bearer YOUR_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"filename":"logo.png","mimeType":"image/png","size":12345}'`,
  ].join("\n");
  const fetchSnippet = [
    `const res = await fetch("${base}/api/projects/${projectId}/upload/presign", {`,
    `  method: "POST",`,
    `  headers: {`,
    `    "Authorization": "Bearer YOUR_API_KEY",`,
    `    "Content-Type": "application/json",`,
    `  },`,
    `  body: JSON.stringify({ filename: "logo.png", mimeType: "image/png", size: 12345 }),`,
    `});`,
    `const { data } = await res.json(); // data.uploadUrl, data.key, data.cdnUrl`,
  ].join("\n");

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Nama key, mis. CI Deploy"
          className="min-w-[200px] flex-1"
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleCreate();
          }}
        />
        <Button onClick={handleCreate} disabled={creating || !newName.trim()}>
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Buat Key Baru
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Memuat API key…
        </div>
      ) : error ? (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : keys.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-6 text-center text-sm text-zinc-500">
          Belum ada API key untuk project ini. Buat satu untuk upload
          programatik dari server / CI.
        </p>
      ) : (
        <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-800">
          {keys.map((key) => (
            <div
              key={key.id}
              className="flex flex-wrap items-center gap-3 bg-zinc-900 px-4 py-3"
            >
              <KeyRound className="h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-100">
                  {key.name}
                </p>
                <p className="font-mono text-xs text-zinc-500">
                  {key.prefix}… • dibuat {formatDateTime(key.createdAt)}
                  {key.lastUsedAt
                    ? ` • terakhir dipakai ${formatDateTime(key.lastUsedAt)}`
                    : " • belum pernah dipakai"}
                </p>
              </div>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setConfirmRevoke(key)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Cabut
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6">
        <h4 className="mb-2 text-sm font-semibold text-zinc-100">
          Contoh pemakaian
        </h4>
        <p className="mb-2 text-xs text-zinc-500">
          Key dipakai sebagai Bearer token. Ganti{" "}
          <code className="font-mono text-zinc-300">YOUR_API_KEY</code> dengan
          key asli — jangan commit key ke repo.
        </p>
        <div className="space-y-3">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">cURL</span>
              <button
                onClick={() => copySnippet(curlSnippet)}
                className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline"
              >
                <Copy className="h-3 w-3" /> Salin
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-300">
              {curlSnippet}
            </pre>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">fetch (JavaScript)</span>
              <button
                onClick={() => copySnippet(fetchSnippet)}
                className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline"
              >
                <Copy className="h-3 w-3" /> Salin
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-300">
              {fetchSnippet}
            </pre>
          </div>
        </div>
      </div>

      <Dialog
        open={rawKey !== null}
        onOpenChange={(v) => {
          if (!v) setRawKey(null);
        }}
        title="API key dibuat — salin sekarang"
        description={`Key "${rawKeyName}" hanya ditampilkan SEKALI. Setelah dialog ini ditutup, key lengkap tidak bisa dilihat lagi.`}
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Simpan key ini di tempat aman (secret manager / .env server).
              Jangan membagikannya di chat, screenshot, atau repo publik.
            </p>
          </div>
          <code className="block break-all rounded-lg bg-zinc-950 p-3 font-mono text-sm text-emerald-300">
            {rawKey}
          </code>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={copyRawKey}>
              <Copy className="h-4 w-4" /> Salin Key
            </Button>
            <Button
              onClick={() => setRawKey(null)}
            >
              Saya sudah menyimpannya
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={confirmRevoke !== null}
        onOpenChange={(v) => {
          if (!v) setConfirmRevoke(null);
        }}
        title="Cabut API key?"
        description={`Key "${confirmRevoke?.name ?? ""}" (${confirmRevoke?.prefix ?? ""}…) akan langsung berhenti berfungsi. Aplikasi yang masih memakainya akan gagal autentikasi.`}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmRevoke(null)}>
            Batal
          </Button>
          <Button variant="danger" onClick={handleRevoke} disabled={revoking}>
            {revoking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Cabut Key
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
