import type { AssetDoc, ProjectDoc } from "@/types/firestore";

/**
 * Demo seed data (flagged `isDemo`) shown when the app runs in demo mode
 * with an empty MockStore. Nothing here is persisted or uploaded.
 */

export const DEMO_PROJECT: ProjectDoc = {
  id: "demo-project-1",
  userId: "demo-user",
  name: "Demo Project",
  slug: "demo-project",
  allowedOrigins: ["*"],
  cacheVersion: 1,
  totalAssets: 2,
  totalStorageBytes: 184_320,
  createdAt: "2026-12-09T00:00:00.000Z",
};

export const DEMO_ASSETS: AssetDoc[] = [
  {
    id: "demo-asset-1",
    filename: "hero-banner.webp",
    originalName: "hero-banner.png",
    mimeType: "image/webp",
    size: 120_000,
    storageKey: "demo/hero-banner.webp",
    cdnUrl: "https://cdn.example.com/demo-project/demo/hero-banner.webp",
    deleteToken: "demo-token-1",
    folderPath: "/",
    projectId: DEMO_PROJECT.id,
    userId: "demo-user",
    createdAt: "2026-12-09T00:00:00.000Z",
  },
  {
    id: "demo-asset-2",
    filename: "logo.svg",
    originalName: "logo.svg",
    mimeType: "image/svg+xml",
    size: 64_320,
    storageKey: "demo/logo.svg",
    cdnUrl: "https://cdn.example.com/demo-project/demo/logo.svg",
    deleteToken: "demo-token-2",
    folderPath: "/",
    projectId: DEMO_PROJECT.id,
    userId: "demo-user",
    createdAt: "2026-12-09T00:00:00.000Z",
  },
];

export interface DemoSeed {
  project: ProjectDoc;
  assets: AssetDoc[];
  isDemo: true;
}

export function getDemoSeed(): DemoSeed {
  return { project: DEMO_PROJECT, assets: DEMO_ASSETS, isDemo: true };
}
