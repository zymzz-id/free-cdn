import test from "node:test";
import assert from "node:assert/strict";
import { SlidingWindowRateLimiter, getClientIp } from "../src/lib/rate-limit";

test("sliding window: allows N requests then rejects", async () => {
  const limiter = new SlidingWindowRateLimiter();
  const limit = 3;
  const windowMs = 60_000;
  for (let i = 0; i < limit; i++) {
    const res = await limiter.check("key-1", limit, windowMs);
    assert.equal(res.allowed, true);
    assert.equal(res.retryAfterSeconds, 0);
  }
  const denied = await limiter.check("key-1", limit, windowMs);
  assert.equal(denied.allowed, false);
  assert.ok(denied.retryAfterSeconds >= 1);
  assert.ok(denied.retryAfterSeconds <= 60);
});

test("sliding window: different keys are independent", async () => {
  const limiter = new SlidingWindowRateLimiter();
  for (let i = 0; i < 5; i++) {
    assert.equal((await limiter.check("a", 2, 60_000)).allowed, i < 2);
  }
  assert.equal((await limiter.check("b", 2, 60_000)).allowed, true);
});

test("sliding window: window reset after expiry", async () => {
  const limiter = new SlidingWindowRateLimiter();
  const windowMs = 50;
  assert.equal((await limiter.check("k", 1, windowMs)).allowed, true);
  assert.equal((await limiter.check("k", 1, windowMs)).allowed, false);
  await new Promise((resolve) => setTimeout(resolve, 80));
  const after = await limiter.check("k", 1, windowMs);
  assert.equal(after.allowed, true);
});

test("sliding window: old hits slide out (partial window)", async () => {
  const limiter = new SlidingWindowRateLimiter();
  const windowMs = 100;
  assert.equal((await limiter.check("k", 2, windowMs)).allowed, true);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal((await limiter.check("k", 2, windowMs)).allowed, true);
  // Third hit within the window of the second hit is still denied.
  assert.equal((await limiter.check("k", 2, windowMs)).allowed, false);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal((await limiter.check("k", 2, windowMs)).allowed, true);
});

test("getClientIp: x-forwarded-for first entry wins", () => {
  const req = new Request("https://example.com/", {
    headers: {
      "x-forwarded-for": "203.0.113.5, 70.41.3.18, 150.172.238.4",
      "x-real-ip": "198.51.100.7",
    },
  });
  assert.equal(getClientIp(req), "203.0.113.5");

  const req2 = new Request("https://example.com/", {
    headers: { "x-real-ip": "198.51.100.7" },
  });
  assert.equal(getClientIp(req2), "198.51.100.7");

  const req3 = new Request("https://example.com/");
  assert.equal(getClientIp(req3), "unknown");
});
