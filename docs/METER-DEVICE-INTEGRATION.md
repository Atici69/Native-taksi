# Yetkili taksimetre ve Taxi Financial Device entegrasyon sözleşmesi

## Temel kural
TAG Taksi taksimetre değildir. Yolcunun nihai ücreti, ilgili araçta mevzuata uygun ve onaylı taksimetre/Taxi Financial Device tarafından kaydedilen TRY tutarıdır. Uygulama içinden sürücü veya yolcu tarafından elle girilen bir rakamla yolculuk tamamlanamaz.

## Cihaz kaydı ve onayı
- Her fiziksel/lojik meter cihazı bir onaylı ticari araca bağlanır.
- `provider_code` ve `external_device_id` benzersizdir.
- İmza doğrulama anahtarının kendisi veritabanında tutulmaz; secret manager referansı saklanır.
- Cihaz önce `pending` olarak kaydedilir; operations/system_admin onayından sonra `active` olur.
- İptal edilen cihaz `revoked` olarak kalır ve yeni yolculuk tamamlayamaz.

## Yolculuk tamamlanması
`POST /v1/rides/{rideId}/meter-completion` yalnızca atanmış sürücünün oturumuyla çağrılabilir. Gönderilen device ID, transaction reference, TRY tutarı, cihaz zamanı ve signed payload provider adapter tarafından kriptografik olarak doğrulanır. Backend ayrıca cihazın ilgili araca bağlı, aktif ve tarih aralığında olduğunu; yolculuğun `in_progress` olduğunu ve cihaz zamanının yolculuk başlangıcından sonra geldiğini kontrol eder.

Başarılı doğrulamada tek transaction içinde:
- `meter_transactions` tablosuna cihaz/işlem/ücret/payload SHA-256 kanıtı yazılır.
- `rides` yalnızca backend tarafından `meter_signature_verified=true` ile `completed` yapılır.
- Değiştirilemeyen `ride_events` ve audit kayıtları eklenir.
- Cihaz + transaction reference tekrar kullanımı unique constraint ile engellenir.

## Sağlayıcı entegrasyonu bekleyen konular
Hangi onaylı taksimetre/Taxi Financial Device sağlayıcısının kullanılacağı henüz seçilmedi. Bu nedenle provider-specific signature parser, key resolver ve canlı endpoint enjeksiyonu yoktur; meter completion route sağlayıcı adaptörü bağlanana kadar 503 döndürür. Gerçek cihaz sertifikası, imza örnekleri, sandbox erişimi ve provider onayı olmadan bu modül üretimde etkinleştirilmemelidir.
