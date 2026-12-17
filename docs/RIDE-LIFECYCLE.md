# Yolculuk yaşam döngüsü ve taksimetre kanıtı

## Durum akışı
requested → accepted → driver_arrived → in_progress → completed

İzin verilen bekleme aşamalarında iptal mümkündür. Tamamlanmış ve iptal edilmiş yolculuklar terminal durumdur. Normal durum geçiş fonksiyonu completed durumuna geçişi reddeder.

## Nihai ücret güvenlik kapısı
- Yolculuk tamamlanırken taksimetre cihaz kimliği, işlem referansı, TRY kuruş tutarı, zaman damgası ve imzalı payload alınır.
- API, yetkili üretici/sağlayıcı adaptörüne doğrulatmadan yolculuğu tamamlanmış saymamalıdır.
- Mobil istemciden gelen `verified=true` benzeri bir bayrak güven kanıtı değildir.
- Bu PR yalnızca doğrulayıcı adaptör sözleşmesini ve domain kapısını tanımlar. Gerçek üretici SDK/API bağlantısı henüz yoktur.

## Veri tutarlılığı
- Her durum değişikliği ride_events tablosuna append-only olay olarak yazılmalıdır.
- `idempotency_key` aynı komutun yinelenmesini engeller.
- `rides.version` optimistic concurrency için kullanılacaktır; aynı çağrıya eşzamanlı kabul girişimleri DB transaction/conditional update ile tekilleştirilmelidir.
- Olay kaydı ve yolculuk satırı güncellemesi tek transaction içinde yapılmalıdır.

## Bu PR'ın sınırı
Domain durum makinesi, doğrulanmış taksimetre kanıtı sözleşmesi, olay geçmişi şeması ve testler dahildir. HTTP endpoint'leri, dispatch reservation, DB transaction repository ve gerçek cihaz sağlayıcısı entegrasyonu henüz dahil değildir.
