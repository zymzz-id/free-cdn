import test from "node:test";
import assert from "node:assert/strict";
import {
  generateApiKey,
  generateDeleteToken,
  generateId,
  sha256Hex,
  timingSafeEqual,
  slugify,
  isReservedSlug,
} from "../src/lib/crypto";

test("generateApiKey: fcdn_live_ + 32 hex chars, consistent hash + prefix", () => {
  const a = generateApiKey();
  const b = generateApiKey();
  assert.match(a.key, /^fcdn_live_[0-9a-f]{32}$/);
  assert.notEqual(a.key, b.key);
  assert.equal(a.key.length, "fcdn_live_".length + 32);
  assert.equal(a.prefix, a.key.slice(0, 12));
  assert.match(a.prefix, /^fcdn_live_/);
  assert.equal(a.keyHash, sha256Hex(a.key));
  assert.match(a.keyHash, /^[0-9a-f]{64}$/);
});

test("sha256Hex: known vector + deterministic", () => {
  assert.equal(
    sha256Hex("hello"),
    "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
  );
  assert.equal(sha256Hex("hello"), sha256Hex("hello"));
  assert.notEqual(sha256Hex("hello"), sha256Hex("world"));
});

test("generateDeleteToken: 64 lowercase hex chars, unique", () => {
  const t1 = generateDeleteToken();
  const t2 = generateDeleteToken();
  assert.match(t1, /^[0-9a-f]{64}$/);
  assert.notEqual(t1, t2);
});

test("generateId: UUID v4 format, unique", () => {
  const id = generateId();
  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.notEqual(id, generateId());
});

test("timingSafeEqual: equal, unequal, different length", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
  assert.equal(timingSafeEqual("abc", "abcd"), false);
  assert.equal(timingSafeEqual("", ""), true);
});

test("slugify + reserved slugs", () => {
  assert.equal(slugify("My Cool Project!"), "my-cool-project");
  assert.equal(slugify("  Hello   World  "), "hello-world");
  assert.equal(slugify("under_score name"), "under-score-name");
  assert.equal(slugify("UPPER"), "upper");
  for (const reserved of ["public", "api", "admin", "dashboard", "cdn", "auth", "login", "settings"]) {
    assert.equal(isReservedSlug(reserved), true, reserved);
    assert.equal(isReservedSlug(reserved.toUpperCase()), true);
  }
  assert.equal(isReservedSlug("my-project"), false);
  assert.equal(isReservedSlug("publicx"), false);
});
