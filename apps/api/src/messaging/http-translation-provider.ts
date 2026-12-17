import type { TranslationProvider, TranslationResult } from "./translation-provider.js";

export interface HttpTranslationProviderOptions {
  endpoint: string;
  apiToken: string;
  providerId?: string;
  fetcher?: typeof fetch;
}

export class HttpTranslationProvider implements TranslationProvider {
  private readonly endpoint: URL;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: HttpTranslationProviderOptions) {
    this.endpoint = new URL(options.endpoint);
    if (this.endpoint.protocol !== "https:" || this.endpoint.username ||
      this.endpoint.password || this.endpoint.search || this.endpoint.hash) {
      throw new TypeError("Translation endpoint must be HTTPS without embedded credentials or query.");
    }
    if (!options.apiToken.trim() || options.apiToken.length > 4096) {
      throw new TypeError("Translation API token is invalid.");
    }
    this.fetcher = options.fetcher ?? fetch;
  }

  async translate(input: {
    text: string;
    sourceLanguage: "tr" | "en" | "ar";
    targetLanguage: "tr" | "en" | "ar";
  }): Promise<TranslationResult> {
    if (!input.text.trim() || input.text.length > 2000 ||
      input.sourceLanguage === input.targetLanguage) {
      throw new TypeError("Translation request is invalid.");
    }
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
      headers: {
        authorization: `Bearer ${this.options.apiToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      throw new Error(`Translation provider rejected request (HTTP ${response.status}).`);
    }
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" ||
      typeof (payload as { translatedText?: unknown }).translatedText !== "string") {
      throw new Error("Translation provider response is invalid.");
    }
    const translatedText = (payload as { translatedText: string }).translatedText.trim();
    if (!translatedText || translatedText.length > 4000) {
      throw new Error("Translation provider returned invalid translated text.");
    }
    return {
      translatedText,
      providerId: this.options.providerId?.trim() || "configured-http-translation",
    };
  }
}
