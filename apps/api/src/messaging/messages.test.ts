import assert from "node:assert/strict";
import test from "node:test";
import { createMessage, translateForRecipient, type TranslationProvider } from "./messages.js";

const conversation = { id: "conversation-1", participantIds: ["passenger-1", "driver-1"] as const };
const now = new Date("2026-12-17T12:00:00.000Z");

test("only conversation participants can send bounded text messages", () => {
  const message = createMessage(conversation, {
    conversationId: conversation.id,
    senderId: "passenger-1",
    body: "  Merhaba, geliyorum.  ",
    createdAt: now,
  });
  assert.equal(message.body, "Merhaba, geliyorum.");
  assert.throws(() => createMessage(conversation, {
    conversationId: conversation.id,
    senderId: "other-user",
    body: "Hello",
    createdAt: now,
  }), /participants/);
  assert.throws(() => createMessage(conversation, {
    conversationId: conversation.id,
    senderId: "driver-1",
    body: " ",
    createdAt: now,
  }), /empty/);
});

test("translation is skipped when disabled or languages already match", async () => {
  const provider: TranslationProvider = {
    translate: async () => { throw new Error("Provider should not be called."); },
  };
  const disabled = await translateForRecipient("Merhaba", "tr", { enabled: false, language: "en" }, provider);
  const sameLanguage = await translateForRecipient("Merhaba", "tr", { enabled: true, language: "tr" }, provider);
  assert.equal(disabled.translated, false);
  assert.equal(sameLanguage.translated, false);
});

test("translation uses recipient preference and preserves original outside adapter", async () => {
  const provider: TranslationProvider = {
    translate: async ({ text, sourceLanguage, targetLanguage }) => ({
      translatedText: `[ ${sourceLanguage}->${targetLanguage} ] ${text}`,
      providerId: "configured-translation-provider",
    }),
  };
  const result = await translateForRecipient(
    "Merhaba", "tr", { enabled: true, language: "en" }, provider,
  );
  assert.equal(result.text, "[ tr->en ] Merhaba");
  assert.equal(result.translated, true);
  assert.equal(result.providerId, "configured-translation-provider");
});
