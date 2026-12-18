# Korumalı API ve yolculuk dağıtımı

## Yolcu
- `POST /v1/rides` — Bearer token + `Idempotency-Key`; pickup ve isteğe bağlı destination koordinatlarını alır. Sunucu 90 saniyelik dispatch penceresi açar ve ilk kabul esaslı sürücü tekliflerini oluşturur.
- Aynı idempotency anahtarı ve aynı payload tekrar gönderilirse mevcut yolculuk döndürülür; farklı payload reddedilir.
- Yolcu başına aynı anda tek aktif anlık yolculuk DB unique index ile korunur.

## Sürücü
- `POST /v1/driver/location-consent` — konum paylaşım iznini sunucuya kaydeder. İzin iptali sürücüyü çevrim dışı yapar ve canlı konumu siler.
- `POST /v1/driver/presence` — çevrim içi/çevrim dışı. Çevrim içi için onaylı araç ve geçerli konum izni gerekir. Aktif yolculuk varken çevrim dışı olma reddedilir.
- `POST /v1/driver/location` — yalnızca authenticated driver kimliği için koordinat günceller; istemcinin gönderdiği user ID/consent/online bayrakları kullanılmaz.
- `POST /v1/rides/{rideId}/accept` — yalnızca geçerli teklif, onaylı sürücü/araç, aktif konum izni, pozitif cüzdan bakiyesi ve boş sürücü durumu varsa kabul eder. Aynı anda ilk kabul kazanır.

## Bayi ve operasyon
- `POST /v1/dealer/drivers/{driverId}/wallet/topups` — dealer role, aktif bayi-sürücü ataması, onaylı sürücü/araç ve yeterli bayi bakiyesiyle idempotent TRY kuruş yüklemesi.
- `POST /v1/wallet/provision` — authenticated yolcu, onaylı sürücü veya bayinin kendi rolüne uygun wallet account'larını oluşturur.
- `GET /v1/passenger/wallet` ve `GET /v1/passenger/wallet/ledger?limit=20` — yalnızca authenticated yolcunun TAG Cüzdan bakiyesi ve hareketlerini kuruş cinsinden okur.
- `/v1/admin/driver-applications/{id}/review`, `/v1/admin/driver-documents/{id}/review`, `/v1/admin/vehicles/{id}/review` — operations/system_admin yetkili inceleme endpoint'leri.

## Dispatch worker
API sunucusu her 5 saniyede bir henüz süresi dolmamış `requested` yolculukları tarar. PostGIS ile 3 km içindeki, onaylı, çevrim içi, konum izni geçerli ve pozitif cüzdanlı sürücüleri sıralar. Teklifler `ride_dispatch_offers` tablosuna, uygulama içi ve push bildirim komutları transactional outbox'a yazılır. Push teslim worker/provider henüz bağlanmadığı için push outbox kayıtları bekler; bu aşama gerçek push bildirimi gönderildiği anlamına gelmez.

## Yolcu TAG Cüzdan sınırı
Yolcu için ayrı `passenger_available` hesabı vardır; sürücünün `driver_available` hesabı ve taksimetre ücretiyle karıştırılmaz. Bu API yalnızca hesap oluşturma, bakiye ve defter geçmişi okumasını sağlar. Kartla bakiye yükleme, iade ve ödeme tahsilatı aktif değildir; lisanslı ödeme/e-para sağlayıcısı, merchant hesabı, mutabakat ve hukuki/mali inceleme tamamlanmadan para hareketi oluşturulmaz. Nakit yolculuk otomatik olarak TAG Cüzdan'a kredi yazmaz.

## Önemli sınırlar
- Bu API taksimetre değildir; yolculuk tamamlanması yalnızca yetkili taksimetre/Taxi Financial Device sağlayıcısından doğrulanmış imzalı kanıtla mümkün olmalıdır.
- Ücret pazarlığı/teklif verme yoktur. Yolcunun nihai ödemesi onaylı taksimetrenin gerçek tutarıdır.
- %10 + KDV hizmet bedelinin matrahı ve tahsilat olayı kesinleşmediğinden hiçbir top-up veya yolculuk işlemine otomatik eklenmez.
- SMS firması seçilmediği için OTP route'ları server.ts üzerinde etkinleştirilmemiştir. SMS sağlayıcı adaptörü ve secret ayarı tamamlanmalıdır.
- Harita sağlayıcısı, WebSocket/real-time passenger tracking, push worker ve gerçek Postgres/PostGIS entegrasyon testleri hâlâ tamamlanmalıdır.
