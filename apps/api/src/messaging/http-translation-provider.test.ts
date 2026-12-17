import assert from "node:assert/strict";
import test from "node:test";
import { HttpTranslationProvider } from "./http-translation-provider.js";

test("HTTP translation provider sends authenticated bounded JSON request", async () => {
  let captured: RequestInit | undefined;
  const provider = new HttpTranslationProvider({
    endpoint: "https://translation.example/v1/translate",
    apiToken: "secret-token",
    fetcher: async (_input, init) => {
      captured = init;
      return new Response(JSON.stringify({ translatedText: "Hello" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  const result = await provider.translate({
    text: "Merhaba",
    sourceLanguage: "tr",
    targetLanguage: "en",
  });
  assert.equal(result.translatedText, "Hello");
  assert.equal(result.providerId, "configured-http-translation");
  assert.equal(captured?.method, "POST");
  assert.equal((captured?.headers as Record<string, string>).authorization, "Bearer secret-token");
  assert.deepEqual(JSON.parse(String(captured?.body)), {
    text: "Merhaba",
    sourceLanguage: "tr",
    targetLanguage: "en",
  });
  assert.equal(captured?.redirect, "error");
});

test("HTTP translation provider rejects insecure or credential-bearing endpoints", () => {
  for (const endpoint of [
    "http://translation.example/v1",
    "https://user:pass@translation.example/v1",
    "https://translation.example/v1?token=secret",
    "https://translation.example/v1#fragment",
  ]) {
    assert.throws(() => new HttpTranslationProvider({ endpoint, apiToken: "secret" }));
  }
  assert.throws(() => new HttpTranslationProvider({
    endpoint: "https://translation.example/v1",
    apiToken: " ",
  }));
});

test("HTTP translation provider rejects invalid input and provider responses", async () => {
  const provider = new HttpTranslationProvider({
    endpoint: "https://translation.example/v1",
    apiToken: "secret",
    fetcher: async () => new Response(JSON.stringify({ translatedText: " " }), { status: 200 }),
  });
  await assert.rejects(provider.translate({
    text: "Merhaba",
    sourceLanguage: "tr",
    targetLanguage: "en",
  }), /invalid translated text/);
  await assert.rejects(provider.translate({
    text: "Merhaba",
    sourceLanguage: "tr",
    targetLanguage: "tr",
  }), /request is invalid/);
});

test("HTTP translation provider surfaces non-success responses", async () => {
  const provider = new HttpTranslationProvider({
    endpoint: "https://translation.example/v1",
    apiToken: "secret",
    fetcher: async () => new Response("unavailable", { status: 503 }),
  });
  await assert.rejects(provider.translate({
    text: "Merhaba",
    sourceLanguage: "tr",
    targetLanguage: "en",
  }), /HTTP 503/);
});
