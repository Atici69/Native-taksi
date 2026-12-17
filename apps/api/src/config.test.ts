import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "./config.js";

test("translation provider is optional when not configured", () => {
  const config = loadConfig({ NODE_ENV: "test" });
  assert.equal(config.TRANSLATION_API_URL, undefined);
  assert.equal(config.TRANSLATION_API_TOKEN, undefined);
});

test("translation provider credentials must be configured together", () => {
  assert.throws(() => loadConfig({
    NODE_ENV: "test",
    TRANSLATION_API_URL: "https://translate.example/v1",
  }));
  assert.throws(() => loadConfig({
    NODE_ENV: "test",
    TRANSLATION_API_TOKEN: "secret",
  }));
});

test("translation endpoint must use HTTPS and must not embed credentials or query", () => {
  for (const endpoint of [
    "http://translate.example/v1",
    "https://user:pass@translate.example/v1",
    "https://translate.example/v1?token=secret",
    "https://translate.example/v1#fragment",
  ]) {
    assert.throws(() => loadConfig({
      NODE_ENV: "test",
      TRANSLATION_API_URL: endpoint,
      TRANSLATION_API_TOKEN: "secret",
    }));
  }
});

test("complete HTTPS translation configuration is accepted", () => {
  const config = loadConfig({
    NODE_ENV: "test",
    TRANSLATION_API_URL: "https://translate.example/v1",
    TRANSLATION_API_TOKEN: "secret",
  });
  assert.equal(config.TRANSLATION_API_URL, "https://translate.example/v1");
});
