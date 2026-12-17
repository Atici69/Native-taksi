# Bildirim kuyruğu

- Uygulama olayları doğrudan dış push/e-posta/SMS sağlayıcısına senkron bağlanmaz; transactional outbox'a yazılır.
- Her komut benzersiz idempotency anahtarı taşır.
- Worker kayıtları kilitleyerek işler, başarı/başarısızlık durumunu kaydeder ve geçici hatalarda artan bekleme süresiyle tekrar dener.
- Kanal tercihleri kullanıcı bazında tutulur.
- Bildirim içeriği template anahtarı ve sınırlı değişkenlerden oluşur; sağlayıcı kimlik bilgileri yalnızca sunucu ortamında bulunur.
- Push tokenları ayrı güvenli tabloda ve cihaz bazında yönetilmelidir; bu PR'da token deposu yoktur.

## Bu PR'ın sınırı
Domain doğrulaması, retry policy, outbox ve kanal tercihleri dahildir. Gerçek worker, provider adaptörleri (FCM/APNs/e-posta/SMS), push token kaydı ve uygulama içi bildirim ekranı sonraki modüllerdir.
