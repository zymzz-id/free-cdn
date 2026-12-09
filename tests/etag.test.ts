import test from "node:test";
import assert from "node:assert/strict";
import { buildEtag, matchesHotlink } from "../src/lib/cdn";

test("buildEtag: deterministic, versioned, variant-aware", () => {
  const a = buildEtag(1, "u/abc/photo.png", "w=800");
  const b = buildEtag(1, "u/abc/photo.png", "w=800");
  assert.equal(a, b);
  // Format: "v{cacheVersion}-{16 hex}".
  assert.match(a, /^"v1-[0-9a-f]{16}"$/);
  // Different cache version -> different ETag (purge works).
  assert.notEqual(a, buildEtag(2, "u/abc/photo.png", "w=800"));
  // Different transform query -> different ETag.
  assert.notEqual(a, buildEtag(1, "u/abc/photo.png", "w=400"));
  // Different key -> different ETag.
  assert.notEqual(a, buildEtag(1, "u/abc/other.png", "w=800"));
  // Empty query is stable too.
  assert.equal(buildEtag(1, "k", ""), buildEtag(1, "k", ""));
});

test("matchesHotlink: public when no rules", () => {
  assert.equal(matchesHotlink("https://evil.com/", []), true);
  assert.equal(matchesHotlink(null, []), true);
  assert.equal(matchesHotlink("https://anything.example/", ["*"]), true);
});

test("matchesHotlink: exact origin", () => {
  const allowed = ["https://app.example.com"];
  assert.equal(matchesHotlink("https://app.example.com/", allowed), true);
  assert.equal(matchesHotlink("https://app.example.com:443/", allowed), true);
  assert.equal(matchesHotlink("https://evil.com/", allowed), false);
  assert.equal(matchesHotlink(null, allowed), false);
});

test("matchesHotlink: wildcard subdomains", () => {
  const allowed = ["*.example.com"];
  assert.equal(matchesHotlink("https://blog.example.com/", allowed), true);
  assert.equal(matchesHotlink("https://a.b.example.com/", allowed), true);
  // Apex itself is NOT matched by *.example.com.
  assert.equal(matchesHotlink("https://example.com/", allowed), false);
  // Different domain is not matched.
  assert.equal(matchesHotlink("https://example.com.evil.com/", allowed), false);
  assert.equal(matchesHotlink("https://notexample.com/", allowed), false);
});

test("matchesHotlink: mixed rules", () => {
  const allowed = ["https://app.example.com", "*.cdn.example.org"];
  assert.equal(matchesHotlink("https://app.example.com/", allowed), true);
  assert.equal(matchesHotlink("https://x.cdn.example.org/", allowed), true);
  assert.equal(matchesHotlink("https://other.com/", allowed), false);
});
