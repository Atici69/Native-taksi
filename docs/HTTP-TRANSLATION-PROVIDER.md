# TAG Taksi HTTP çeviri sağlayıcısı

API, yolcu ve sürücü mesajları için sağlayıcıdan bağımsız `TranslationProvider` arayüzünü korur. Bu değişiklik, bu arayüze HTTPS tabanlı bir HTTP adaptörü ekler.

## Sunucu yapılandırması

Aşağıdaki ortam değişkenleri birlikte tanımlanır:

- `TRANSLATION_API_URL`: HTTPS JSON endpoint adresi.
- `TRANSLATION_API_TOKEN`: endpoint için Bearer token.

Endpoint'e `POST` isteği gönderilir:

```json
{
  "text": "Merhaba",
  "sourceLanguage": "tr",
  "targetLanguage": "en"
}
```

Başarılı yanıt:

```json
{
  "translatedText": "Hello"
}
```

## Güvenlik ve hata davranışı

- HTTP kabul edilmez; endpoint HTTPS olmalıdır.
- URL içinde kullanıcı adı, parola, query veya fragment kabul edilmez.
- Redirect izlenmez.
- Token yalnızca API sunucusunda tutulur; mobil uygulamaya gönderilmez.
- İstek beş saniyede zaman aşımına uğrar.
- Geçersiz/başarısız sağlayıcı yanıtı çeviri olarak kaydedilmez; mevcut mesaj akışı orijinal metni göstermeye devam eder.
- Yapılandırma eksik veya yarımsa API başlangıç yapılandırması reddedilir.

## Sağlayıcı bağlantısı

Bu adaptör belirli bir ticari çeviri şirketinin hesabını veya API anahtarını sağlamaz. Seçilen sağlayıcının yukarıdaki JSON sözleşmesini sunan HTTPS relay/adapter endpoint'i gerekir. Gerçek sağlayıcı endpoint'i ve token sunucu ortamına eklenmeden otomatik çeviri etkinleşmez. Bu nedenle sağlayıcı ayarı yokken sistem sahte çeviri göstermez.
