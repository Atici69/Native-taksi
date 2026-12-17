export type MessageLanguage = "tr" | "en" | "ar";

export interface Conversation {
  id: string;
  participantIds: readonly [string, string];
  rideId?: string;
}

export interface MessageInput {
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: Date;
}

export interface TranslationPreference {
  enabled: boolean;
  language: MessageLanguage;
}

export interface TranslationProvider {
  translate(input: {
    text: string;
    sourceLanguage: MessageLanguage;
    targetLanguage: MessageLanguage;
  }): Promise<{ translatedText: string; providerId: string }>;
}

export function createMessage(
  conversation: Conversation,
  input: MessageInput,
): Readonly<MessageInput> {
  if (input.conversationId !== conversation.id ||
    !conversation.participantIds.includes(input.senderId)) {
    throw new Error("Only conversation participants may send messages.");
  }
  const body = input.body.trim();
  if (!body || body.length > 2000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(body)) {
    throw new RangeError("Message body is empty or exceeds allowed text constraints.");
  }
  if (!Number.isFinite(input.createdAt.getTime())) {
    throw new TypeError("Message timestamp is invalid.");
  }
  return Object.freeze({ ...input, body });
}

export async function translateForRecipient(
  text: string,
  sourceLanguage: MessageLanguage,
  recipient: TranslationPreference,
  provider: TranslationProvider,
): Promise<{ text: string; translated: boolean; providerId?: string }> {
  if (!recipient.enabled || sourceLanguage === recipient.language) {
    return { text, translated: false };
  }
  const result = await provider.translate({
    text,
    sourceLanguage,
    targetLanguage: recipient.language,
  });
  if (!result.translatedText.trim() || result.translatedText.length > 4000 ||
    !result.providerId.trim()) {
    throw new Error("Translation provider returned an invalid result.");
  }
  return {
    text: result.translatedText,
    translated: true,
    providerId: result.providerId,
  };
}
