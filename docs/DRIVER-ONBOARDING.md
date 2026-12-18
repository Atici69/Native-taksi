# Sürücü başvurusu ve belge yükleme

## Akış
1. Yolcu hesabı `POST /v1/driver/applications` ile sürücü başvurusu açar. Sürücü rolü atanır; bu tek başına çağrı kabul etme yetkisi vermez.
2. Araç bilgileri `POST /v1/driver/vehicles` ile kaydedilir ve yönetici onayı bekler.
3. Zorunlu belgeler için `POST /v1/driver/documents/upload-intent` imzalı, kısa ömürlü private upload URL'si üretir. Dosya doğrudan private storage'a yüklenir.
4. `PUT /v1/driver/applications/driver-card-number` ile şoför kartı numarası girilebilir; bunun alternatifi `driver_card` belge türüyle kart görseli yüklemektir.
5. `POST /v1/driver/documents/finalize` storage nesnesinin sahibi, SHA-256 hash'i, içerik türü ve boyutunu provider üzerinden doğrular; DB'ye yalnızca object key/hash/metadata yazılır.
6. Kimlik, sürücü belgesi, araç tescil belgesi ve İBB çalışma ruhsatı QR belgesi zorunludur. Şoför kartı görseli veya kart numarasından biri de zorunludur. Adli sicil, SRC ve psikoteknik belgeleri opsiyoneldir.
7. Zorunlu belgeler, kart görseli/numarası ve en az bir araç tamamlanınca `POST /v1/driver/applications/submit` başvuruyu gönderir.
6. Operations `start-review` ile incelemeyi başlatır; belgeleri ve aracı ayrı ayrı onaylar; sonrasında başvuruyu onaylar veya gerekçeyle reddeder.

## Güvenlik
- İzin verilen dosya türleri PDF/JPEG/PNG; azami dosya boyutu 10 MB.
- Object key segmentleri doğrulanır; `.`/`..` ve path traversal benzeri anahtarlar reddedilir.
- Finalize tekrarında storage hash'i mevcut DB hash'iyle karşılaştırılır; aynı object key altında içerik değişmişse replay reddedilir.
- Object key `drivers/{authenticatedUserId}/` öneki altında olmalı; istemcinin başka kullanıcının dosyasını bağlaması engellenir.
- Dosyanın SHA-256 ve gerçek metadata bilgisi storage provider tarafından doğrulanır; istemci beyanı tek başına kabul edilmez.
- Dosyalar public bucket'a veya GitHub deposuna konmaz.
- Sürücü rolü başvuru açıldığında verilir; sürücü çevrim içi olma ve çağrı kabul etme kontrolleri ayrıca onaylı başvuru/araç şartı arar.
- İlk onaylanan araç otomatik aktif olur; sürücü daha sonra kendi onaylı araçları arasında aktif aracı değiştirebilir.

## Sağlayıcı sınırı
Private object storage sağlayıcısı henüz seçilmediği için server'da `PrivateDocumentStorageProvider` adaptörü bağlanmamıştır. Bu nedenle upload-intent/finalize endpoint'leri storage bağlanana kadar 503 döndürür; gerçek belge yüklemesi varmış gibi gösterilmez.
