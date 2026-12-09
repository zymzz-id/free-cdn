import test from "node:test";
import assert from "node:assert/strict";
import {
  parseTransformParams,
  isRasterImage,
} from "../src/lib/image-optimizer";
import { ApiError } from "../src/lib/api-error";

function params(query: string) {
  return parseTransformParams(new URLSearchParams(query));
}

test("parseTransformParams: valid values + defaults", () => {
  assert.deepEqual(params(""), {
    width: undefined,
    height: undefined,
    fit: "inside",
    quality: 82,
    format: "auto",
  });
  assert.deepEqual(params("w=800&h=600&fit=cover&q=90&f=webp"), {
    width: 800,
    height: 600,
    fit: "cover",
    quality: 90,
    format: "webp",
  });
  // Long aliases work too.
  assert.deepEqual(params("width=100&height=200&quality=50&format=avif"), {
    width: 100,
    height: 200,
    fit: "inside",
    quality: 50,
    format: "avif",
  });
  // Boundary values are accepted.
  assert.equal(params("w=1").width, 1);
  assert.equal(params("w=4096").width, 4096);
  assert.equal(params("q=1").quality, 1);
  assert.equal(params("q=100").quality, 100);
});

test("parseTransformParams: rejects width/height > 4096", () => {
  for (const q of ["w=4097", "h=5000", "w=0", "h=-10", "w=abc", "w=12.5"]) {
    assert.throws(
      () => params(q),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.code, "invalid_transform");
        return true;
      },
      `expected ${q} to be rejected`,
    );
  }
});

test("parseTransformParams: rejects invalid quality", () => {
  for (const q of ["q=0", "q=101", "q=abc", "q=50.5"]) {
    assert.throws(
      () => params(q),
      (err: unknown) => err instanceof ApiError && err.code === "invalid_transform",
      `expected ${q} to be rejected`,
    );
  }
});

test("parseTransformParams: rejects invalid fit/format", () => {
  assert.throws(
    () => params("fit=stretch"),
    (err: unknown) => err instanceof ApiError && err.code === "invalid_transform",
  );
  assert.throws(
    () => params("f=bmp"),
    (err: unknown) => err instanceof ApiError && err.code === "invalid_transform",
  );
  assert.throws(
    () => params("f=gif"),
    (err: unknown) => err instanceof ApiError && err.code === "invalid_transform",
  );
});

test("isRasterImage", () => {
  assert.equal(isRasterImage("image/jpeg"), true);
  assert.equal(isRasterImage("image/png"), true);
  assert.equal(isRasterImage("image/avif"), true);
  assert.equal(isRasterImage("image/svg+xml"), false);
  assert.equal(isRasterImage("video/mp4"), false);
});
