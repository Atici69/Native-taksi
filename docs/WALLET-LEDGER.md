# TAG Cüzdan — defter tasarımı ve kapsam sınırları

## Muhasebe modeli
- Bakiye, değiştirilebilir bir sayı alanı olarak değil, çift taraflı defter kayıtlarının toplamından türetilir.
- Her journal en az iki satır içerir; TRY cinsinden borç toplamı alacak toplamına eşit olmalıdır.
- Tutarlar kayan nokta değil, kuruş cinsinden pozitif tam sayıdır.
- Idempotency anahtarı tekrar gelen aynı finans komutunun ikinci kez işlenmesini önlemek için benzersizdir.
- Journal ve entry satırları append-only'dir. Düzeltme, eski kaydı silerek değil ters kayıt oluşturarak yapılır.
- DB deferred constraint trigger'ı transaction commit anında journal denge kontrolü yapar.

## Hesap tipleri
- driver_available: sürücünün kullanabilir TAG bakiyesi.
- dealer_clearing: bayi yüklemeleri için takas/karşı hesap.
- platform_clearing: platform tahsilat ve mutabakat hesabı.
- platform_revenue: mali olarak onaylanmış hizmet geliri hesabı.

## Kesin güvenlik ilkeleri
- Bakiye kontrolü ve journal yazımı tek DB transaction içinde kilit/uygun izolasyonla yapılmalıdır.
- İdempotency kontrolü ve ledger yazımı aynı transaction kapsamındadır.
- Bayi yetkisi sunucu tarafında doğrulanmalı; bayi yalnızca kendi kapsamındaki sürücülere yükleme yapabilmelidir.
- Aktif yolculuk sürerken cüzdan bakiyesi sıfıra düşse bile yolculuk kesilmez; yalnızca sonraki çağrı kabulü engellenir.
- Finansal kayıt güncelleme/silme endpoint'i olmayacaktır.

## Bu PR'ın kapsamı
Çift taraflı journal doğrulaması, kuruş bazlı domain hesaplaması, append-only PostgreSQL tabloları, denge trigger'ı ve türetilmiş bakiye görünümü.

## Henüz uygulanmayanlar
Gerçek bayi tahsilat entegrasyonu, yükleme onay iş akışı, atomik bakiye kontrolü/yükleme servisleri, iade/ters kayıt API'si, mutabakat raporları ve finans yetki kontrolleri.

## Hizmet bedeli kararı
Konuşulan %10 + KDV oranı bu migration veya domain modelinde uygulanmamıştır. Tahsilatın yükleme anında mı yoksa kullanım sırasında mı olacağı, matrahı, vergi sınıflandırması ve belge akışı kesinleşmeden hizmet bedeli otomatik kesintisi yazılmayacaktır.
