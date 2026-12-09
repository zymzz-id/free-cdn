import test from "node:test";
import assert from "node:assert/strict";
import {
  formatBytes,
  sanitizeFilename,
  sanitizeStorageKey,
  buildCdnUrl,
  buildEmbedSnippets,
} from "../src/lib/formatters";
import { slugify, isReservedSlug } from "../src/lib/crypto";

test("formatBytes", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1024), "1 KB");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(1024 * 1024), "1 MB");
  assert.equal(formatBytes(50 * 1024 * 1024), "50 MB");
  assert.equal(formatBytes(1024 * 1024 * 1024), "1 GB");
  assert.equal(formatBytes(-5), "0 B");
  assert.equal(formatBytes(Number.NaN), "0 B");
});

test("sanitizeFilename: blocks path traversal", () => {
  assert.equal(sanitizeFilename("../../etc/passwd"), "etc-passwd");
  assert.equal(sanitizeFilename("..\\..\\windows\\system32"), "windows-system32");
  assert.equal(sanitizeFilename("/absolute/path/file.png"), "absolute-path-file.png");
  assert.equal(sanitizeFilename("normal-file.jpg"), "normal-file.jpg");
  assert.equal(sanitizeFilename("my photo (1).png"), "my-photo-1-.png");
  assert.equal(sanitizeFilename(""), "file");
  assert.equal(sanitizeFilename("..."), "file");
  assert.equal(sanitizeFilename("../"), "file");
  assert.equal(sanitizeFilename("a/b/c.txt"), "a-b-c.txt");
  // No traversal remnants may survive.
  for (const bad of ["../x", "..\\x", "/etc/passwd", "a/../../b"]) {
    const out = sanitizeFilename(bad);
    assert.ok(!out.includes(".."), out);
    assert.ok(!out.includes("/"), out);
    assert.ok(!out.includes("\\"), out);
  }
});

test("sanitizeStorageKey: strips traversal segments", () => {
  assert.equal(sanitizeStorageKey("../secret/key.png"), "secret/key.png");
  assert.equal(sanitizeStorageKey("/leading/slash.png"), "leading/slash.png");
  assert.equal(sanitizeStorageKey("a//b///c.png"), "a/b/c.png");
});

test("buildCdnUrl: public vs project namespacing", () => {
  assert.equal(
    buildCdnUrl("https://cdn.example.com/", null, "u/abc/file.png"),
    "https://cdn.example.com/u/abc/file.png",
  );
  assert.equal(
    buildCdnUrl("https://cdn.example.com", "my-project", "u/abc/file.png"),
    "https://cdn.example.com/my-project/u/abc/file.png",
  );
});

test("buildEmbedSnippets: per-type HTML", () => {
  const img = buildEmbedSnippets("https://cdn.example.com/a.png", "image/png");
  assert.ok(img.html.includes("<img"));
  assert.ok(img.html.includes("https://cdn.example.com/a.png"));
  assert.equal(img.markdown, "![](https://cdn.example.com/a.png)");
  assert.ok(img.css.includes('url("https://cdn.example.com/a.png")'));
  assert.deepEqual(JSON.parse(img.json), {
    url: "https://cdn.example.com/a.png",
    mimeType: "image/png",
  });

  const video = buildEmbedSnippets("https://cdn.example.com/a.mp4", "video/mp4");
  assert.ok(video.html.includes("<video"));

  const doc = buildEmbedSnippets("https://cdn.example.com/a.pdf", "application/pdf");
  assert.ok(doc.html.includes("<a href="));
});

test("slugify + reserved slug (formatters context)", () => {
  assert.equal(slugify("Free CDN Project 2026"), "free-cdn-project-2026");
  assert.equal(isReservedSlug("cdn"), true);
  assert.equal(isReservedSlug("free-cdn"), false);
});
