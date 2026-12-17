export interface TranslationResult {
  translatedText: string;
  providerId: string;
}

export interface TranslationProvider {
  translate(input: {
    text: string;
    sourceLanguage: "tr" | "en" | "ar";
    targetLanguage: "tr" | "en" | "ar";
  }): Promise<TranslationResult>;
}
