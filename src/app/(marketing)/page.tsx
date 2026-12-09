import {
  Gauge,
  Globe,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  KeyRound,
  ShieldCheck,
  UploadCloud,
  Zap,
} from "lucide-react";
import { InstantDropzone } from "@/components/upload/instant-dropzone";
import { OptimizerPlayground } from "@/components/marketing/optimizer-playground";
import { Badge } from "@/components/ui/badge";

const FEATURES = [
  {
    icon: UploadCloud,
    title: "Upload instan, tanpa login",
    desc: "Seret file, tempel dari clipboard, langsung dapat URL CDN. Tanpa akun, tanpa antrean.",
  },
  {
    icon: ImageIcon,
    title: "Optimasi gambar on-the-fly",
    desc: "Resize, kompres, dan konversi ke WebP / AVIF lewat parameter URL ?w=&h=&q=&fmt=.",
  },
  {
    icon: Globe,
    title: "Edge global Cloudflare",
    desc: "Aset disajikan dari edge terdekat lewat Cloudflare R2 — cepat di mana pun.",
  },
  {
    icon: InfinityIcon,
    title: "Zero egress limit",
    desc: "Tidak ada tagihan bandwidth keluar. Gratis selamanya, bukan trial.",
  },
  {
    icon: KeyRound,
    title: "Project & API key",
    desc: "Kelompokkan aset per project, atur allowed origins, dan upload programatik via API key.",
  },
  {
    icon: ShieldCheck,
    title: "Hotlink protection",
    desc: "Batasi origin yang boleh memakai asetmu. Cache purge instan saat ada perubahan.",
  },
];

const STEPS = [
  {
    n: "1",
    title: "Upload",
    desc: "Seret file ke dropzone di atas atau tempel gambar dengan Ctrl+V.",
  },
  {
    n: "2",
    title: "Dapat URL CDN",
    desc: "Salin URL /cdn/… atau snippet HTML / Markdown / CSS siap tempel.",
  },
  {
    n: "3",
    title: "Optimasi (opsional)",
    desc: "Tambahkan ?w=800&q=80&fmt=webp — gambar di-resize & dikonversi otomatis di edge.",
  },
];

export default function MarketingPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-20">
      <section className="py-14 text-center sm:py-20">
        <div className="mb-5 flex flex-wrap items-center justify-center gap-2">
          <Badge variant="emerald">100% Gratis Selamanya</Badge>
          <Badge variant="cyan">Tanpa Login</Badge>
          <Badge variant="zinc">Zero Egress Limit</Badge>
        </div>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold leading-tight tracking-tight text-zinc-50 sm:text-6xl">
          CDN gratis untuk semua asetmu.{" "}
          <span className="bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
            Tanpa tagihan, tanpa ribet.
          </span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
          Upload gambar, video, dan file apa pun — langsung dapat URL CDN
          global. Optimasi gambar on-the-fly, project &amp; API key untuk
          kebutuhan serius. Gratis selamanya.
        </p>
        <div className="mx-auto mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <Zap className="h-4 w-4 text-emerald-400" /> Upload langsung ke R2
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Gauge className="h-4 w-4 text-cyan-400" /> Optimasi via sharp di edge
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400" /> Hotlink protection
          </span>
        </div>
      </section>

      <section aria-label="Upload instan">
        <InstantDropzone />
      </section>

      <section id="playground" className="mt-14 scroll-mt-20">
        <OptimizerPlayground />
      </section>

      <section id="fitur" className="mt-20 scroll-mt-20">
        <h2 className="text-center text-2xl font-bold text-zinc-50 sm:text-3xl">
          Semua yang kamu butuhkan, tanpa kartu kredit
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-sm text-zinc-400">
          Dibangun di atas Cloudflare R2 + Firebase — infrastruktur gratis
          yang memang dirancang untuk tetap gratis.
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5"
            >
              <f.icon className="mb-3 h-7 w-7 text-emerald-400" />
              <h3 className="font-semibold text-zinc-50">{f.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="cara-kerja" className="mt-20 scroll-mt-20">
        <h2 className="text-center text-2xl font-bold text-zinc-50 sm:text-3xl">
          Cara kerja
        </h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {STEPS.map((s) => (
            <div
              key={s.n}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5"
            >
              <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-sm font-bold text-emerald-300">
                {s.n}
              </span>
              <h3 className="font-semibold text-zinc-50">{s.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mt-20 border-t border-zinc-800 pt-8 text-center text-sm text-zinc-500">
        <p>
          Free &amp; Open CDN — 100% Gratis Selamanya • Tanpa Login • Zero
          Egress Limit
        </p>
        <p className="mt-1">
          Upload publik tidak memerlukan akun. Buat akun gratis untuk project,
          API key, dan analitik.
        </p>
      </footer>
    </div>
  );
}
