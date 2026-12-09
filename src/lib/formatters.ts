/** Human-readable byte size, e.g. 1536 -> "1.5 KB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / Math.pow(1024, i);
  const rounded =
    value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[i]}`;
}

/**
 * Strip path-traversal and hostile characters from an uploaded filename.
 * Removes directory components (`../`, `..\\`, `/`, `\`), NUL bytes and
 * control chars, collapses whitespace, keeps a safe extension. Falls back
 * to "file" when nothing usable remains.
 */
export function sanitizeFilename(name: string): string {
  const base = name
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part !== "" && part !== "." && part !== "..")
    .join("-");
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+/, "")
    .replace(/[.]+$/, "")
    .slice(0, 200);
  if (!cleaned || cleaned === "." || cleaned === "..") return "file";
  // Never return a bare dotfile / extension-only name.
  if (cleaned.startsWith(".")) return `file${cleaned}`;
  return cleaned;
}

/**
 * Make an R2 object key safe: no leading slash, no `..` segments, no
 * backslashes, no control chars. Segments are individually sanitised.
 */
export function sanitizeStorageKey(key: string): string {
  const segments = key
    .replace(/\\/g, "/")
    .split("/")
    .map((seg) => seg.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-"))
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..");
  return segments.join("/");
}

/**
 * Build the public CDN URL for an asset.
 * Public assets live at `<base>/<storageKey>`; project assets are
 * namespaced under the project slug: `<base>/<slug>/<storageKey>`.
 */
export function buildCdnUrl(
  base: string,
  projectSlug: string | null,
  storageKey: string,
): string {
  const cleanBase = base.replace(/\/+$/, "");
  const cleanKey = sanitizeStorageKey(storageKey);
  if (projectSlug) {
    return `${cleanBase}/${encodeURIComponent(projectSlug)}/${cleanKey
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;
  }
  return `${cleanBase}/${cleanKey
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

export interface EmbedSnippets {
  html: string;
  markdown: string;
  css: string;
  json: string;
}

/** Ready-to-paste embed snippets for one CDN URL. */
export function buildEmbedSnippets(
  cdnUrl: string,
  mimeType: string,
): EmbedSnippets {
  const isImage = mimeType.startsWith("image/");
  const isVideo = mimeType.startsWith("video/");
  const isAudio = mimeType.startsWith("audio/");
  const html = isImage
    ? `<img src="${cdnUrl}" alt="" loading="lazy" />`
    : isVideo
      ? `<video src="${cdnUrl}" controls preload="metadata"></video>`
      : isAudio
        ? `<audio src="${cdnUrl}" controls preload="metadata"></audio>`
        : `<a href="${cdnUrl}">Download file</a>`;
  const markdown = isImage
    ? `![](${cdnUrl})`
    : `[Download file](${cdnUrl})`;
  const css = `background-image: url("${cdnUrl}");`;
  const json = JSON.stringify({ url: cdnUrl, mimeType }, null, 2);
  return { html, markdown, css, json };
}
