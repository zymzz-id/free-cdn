import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_MIME_TYPES,
  MAX_PUBLIC_FILE_BYTES,
  MAX_PROJECT_FILE_BYTES,
  validateUpload,
} from "../src/lib/image-optimizer";
import { ApiError } from "../src/lib/api-error";

test("MIME whitelist contains the spec §5A families", () => {
  for (const mime of [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "image/svg+xml",
    "video/mp4",
    "video/webm",
    "audio/mpeg",
    "audio/wav",
    "text/css",
    "application/json",
    "font/woff2",
    "font/ttf",
    "application/pdf",
    "text/plain",
    "application/zip",
  ]) {
    assert.ok(ALLOWED_MIME_TYPES.includes(mime), `missing ${mime}`);
  }
});

test("dangerous MIME types are rejected", () => {
  for (const mime of [
    "application/x-msdownload", // .exe
    "application/x-sh", // .sh
    "application/x-bat", // .bat
    "text/html", // .html
    "application/x-httpd-php", // .php
    "application/octet-stream",
  ]) {
    assert.throws(
      () => validateUpload({ mimeType: mime, size: 100, authenticated: false }),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 415);
        assert.equal(err.code, "unsupported_media_type");
        return true;
      },
      `expected ${mime} to be rejected`,
    );
  }
});

test("public limit is 50 MB, project limit is 250 MB", () => {
  assert.equal(MAX_PUBLIC_FILE_BYTES, 50 * 1024 * 1024);
  assert.equal(MAX_PROJECT_FILE_BYTES, 250 * 1024 * 1024);

  // 50 MB exactly is allowed for public uploads.
  assert.deepEqual(
    validateUpload({
      mimeType: "image/png",
      size: 50 * 1024 * 1024,
      authenticated: false,
    }),
    { ok: true },
  );
  // 50 MB + 1 byte is rejected for public uploads (413).
  assert.throws(
    () =>
      validateUpload({
        mimeType: "image/png",
        size: 50 * 1024 * 1024 + 1,
        authenticated: false,
      }),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 413);
      assert.equal(err.code, "file_too_large");
      return true;
    },
  );
  // Same size is fine for an authenticated project upload.
  assert.deepEqual(
    validateUpload({
      mimeType: "image/png",
      size: 50 * 1024 * 1024 + 1,
      authenticated: true,
    }),
    { ok: true },
  );
  // 250 MB + 1 byte is rejected even for project uploads.
  assert.throws(
    () =>
      validateUpload({
        mimeType: "video/mp4",
        size: 250 * 1024 * 1024 + 1,
        authenticated: true,
      }),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 413);
      return true;
    },
  );
});

test("empty file is rejected", () => {
  assert.throws(
    () => validateUpload({ mimeType: "image/png", size: 0, authenticated: true }),
    (err: unknown) => err instanceof ApiError && err.status === 400,
  );
});
