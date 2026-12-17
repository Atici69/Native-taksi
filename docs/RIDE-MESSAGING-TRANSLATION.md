# Yolculuk içi mesajlaşma ve otomatik çeviri

- Mesajlaşma yalnızca yolculuğun atanmış yolcusu ve sürücüsü arasında, yolculuk `accepted`, `driver_arrived` veya `in_progress` durumundayken açılır.
- Mesaj metni 1–2000 karakter aralığında tutulur; HTML olarak çalıştırılmaz, istemcide düz metin olarak gösterilmelidir.
- Her mesaj authenticated kullanıcıya bağlanır; istemciden gelen sender ID kabul edilmez.
- Aynı idempotency anahtarı tekrar gönderildiğinde aynı mesaj döner; farklı içerikle anahtar tekrar kullanımı reddedilir.
- Kullanıcı başına dakikada 30 mesaj sınırı vardır.
- Kaynak ve alıcı dili kullanıcı profilinden alınır (`tr`, `en`, `ar`). Aynı dilde çeviri servisi çağrılmaz.
- Farklı dillerde mesajın orijinali korunur; provider çevirisi hazırsa alıcıya çevrilmiş metin gösterilir. Provider yoksa veya hata verirse orijinal metin gösterilir ve çeviri durumu `pending/failed` olarak kalır.
- Mesaj bildirimi outbox'a message ID ile yazılır; mesaj gövdesi push payload'ına eklenmez.

## API
- `POST /v1/rides/{rideId}/messages` — `Idempotency-Key` ve `{ body }`.
- `GET /v1/rides/{rideId}/messages` — yalnızca yolculuk katılımcısı okuyabilir.

## Sağlayıcı sınırı
Çeviri sağlayıcısı henüz seçilmedi. Provider adapter arayüzü hazırdır; server şu an sağlayıcı bağlamadan çalışır. Bu durumda mesajlaşma orijinal metinle çalışır, otomatik çeviri gerçekleşmiş gibi gösterilmez. Canlı sohbet için WebSocket/SSE veya push teslimatı sonraki entegrasyon aşamasıdır.
