# TAG Taksi — Mimari Karar Kaydı

## Amaç ve kesin ürün sınırları

TAG Taksi, tek mobil uygulamada yolcu ve sürücü modlarını sunan, Türkiye'de ticari taksi tarifesi ve taksimetre esasına göre çalışan bağımsız bir taksi çağırma platformudur.

**Pazarlık/teklif modeli yoktur.** Yolcu ile sürücü yolculuk fiyatı üzerinde teklif veya karşı teklif vermez. Uygulama fiyatı serbestçe belirlemez; ilgili şehir, taksi sınıfı ve geçerli resmi tarife esas alınır. Nihai ücret, mevzuata uygun ve geçerli taksimetrenin gösterdiği tutardır.

**Kesin izolasyon kuralı:** Bu depo yalnızca `Atici69/Native-taksi` içinde geliştirilir. Hero Taksi (`Atici69/hoptaksi`) deposuna, veritabanına, API uçlarına, bulut kaynaklarına, sırlarına veya dağıtım iş akışlarına değişiklik yapılmaz. Hero Taksi yalnızca ürün gereksinimlerini karşılaştırmak için işlevsel referanstır; kod, kimlik bilgisi, veri veya dağıtım kopyalanmaz.

## Ürün kararları

- Tek uygulama, tek kullanıcı hesabı; kullanıcı yolcu ve sürücü rollerini aynı hesapta etkinleştirebilir.
- Yolcu ve sürücü deneyimleri ayrı gezinme akışlarıdır; rol değiştirme açık ve güvenlidir.
- Sürücü yalnızca yetkili olduğu ticari taksi/araç ve geçerli belgelerle sisteme alınır.
- Yolculuk fiyatında teklif, karşı teklif, pazarlık veya sürücü tarafından serbest fiyat belirleme özelliği bulunmaz.
- Ücret, yetkili makamın belirlediği güncel taksimetre tarifesi ve taksimetrenin yasal ölçüm yöntemine göre oluşur.
- Uygulama, yolculuk öncesinde yalnızca tahmini ücret aralığı gösterebilir; bu tahmin bağlayıcı ücret değildir ve resmi taksimetre tutarının yerine geçmez.
- Yolculuk sonunda mümkün olduğunda taksimetre/taksi mali cihazından alınan doğrulanabilir tutar ve işlem referansı kaydedilir. Elle girilen tutar, yasal taksimetre/mali cihaz kaydının yerine geçmez.
- Sürücü, yetkili bayi kanalıyla ön ödemeli TAG Cüzdan bakiyesi yükler.
- Platform hizmet bedeli ve buna ilişkin KDV, sürücünün TAG Cüzdan bakiyesinden tahsil edilir; yolcuya yapılan taksi yolculuğu ödemesiyle karıştırılmaz.
- Üzerinde konuşulan ticari oran %10 hizmet bedeli + yürürlükteki KDV'dir. Bunun yükleme anında mı yoksa hizmet kullanımı sırasında mı tahsil edileceği ve matrahı ayrıca kesinleştirilmelidir. Kod içine varsayım sabitlenmez.
- Bakiye yetersizliği yeni yolculuk kabulünü engeller; devam eden yolculuk kesilmez.
- Türkçe, İngilizce ve Arapça ilk dil kapsamıdır.

## Önerilen teknoloji mimarisi

### Mobil istemci

Flutter (Dart) ile tek kod tabanından Android ve iOS uygulaması. Flutter, WebView içine site koymak değildir; arayüzü kendi render motoruyla çizer ve cihaz özelliklerine platform kanalları/yerel eklentiler üzerinden erişir. GPS, arka plan konum, push bildirimleri, harita, kamera/belge yükleme, güvenli depolama ve deep link davranışları gerçek cihazlarda ayrıca doğrulanır.

Mobil modüller:
- Kimlik, oturum ve rol seçimi
- Yolcu haritası, konum seçimi ve taksi çağırma
- Tahmini ücret bilgisi (resmi tarife verisiyle, tahmin olduğu açıkça belirtilerek)
- Sürücü ana sayfası, çevrimiçi/çevrimdışı ve çağrı kabulü
- Yolculuk atama ve sürücüye navigasyon
- Canlı yolculuk ve rota
- Taksimetre tutarı/işlem referansı doğrulama entegrasyonu
- Rezervasyonlar ve geçmiş
- TAG Cüzdan, bayi yüklemesi ve işlem dökümü
- Bildirimler, sohbet ve çeviri
- Profil, belgeler, puanlama, destek ve güvenlik

### Sunucu

Başlangıçta modüler monolit: tek dağıtılabilir API, ancak sınırları net modüller.

- API: REST/JSON; canlı olaylar için WebSocket
- Veritabanı: PostgreSQL; konum/mesafe sorguları için PostGIS
- Geçici durum ve hız: Redis
- Arka plan işleri: kuyruk tabanlı bildirim, çeviri, belge tarama ve mutabakat
- Dosyalar: özel object storage; kısa ömürlü imzalı erişim
- Push: FCM ve APNs
- Gözlemlenebilirlik: merkezi yapılandırılmış log, hata izleme, metrik ve denetim kayıtları

Sunucu modülleri:
1. Identity & Access — hesap, doğrulama, oturum, rol ve izinler.
2. Passenger & Driver — profil, sürücü başvurusu, araç ve belge incelemesi.
3. Dispatch — konum, yakın ve uygun taksi bulma, çağrı dağıtımı.
4. Ride Lifecycle — çağrı, kabul, varış, yolculuk başlangıç/bitiş, rezervasyon ve iptal durum makinesi.
5. Tariff & Meter — şehir/segment bazında resmi tarife sürümleri, yürürlük tarihleri, tahmini ücret ve taksimetre tutarı kaydı. Sunucu tahmini tutarı nihai ücret olarak sunamaz.
6. Meter/Taxi Financial Device Integration — mevzuata uygun taksimetre ve taksi mali cihaz üreticilerinin yetkili entegrasyon arayüzleri; cihaz/işlem kimliği, zaman damgası ve tutar doğrulaması. Sertifikalı cihazın yerini alan yazılımsal taksimetre yapılmaz.
7. Location — konum güncellemeleri, paylaşım izinleri, canlı yolculuk.
8. Wallet & Ledger — değiştirilemez muhasebe defteri, bayi yüklemesi, borç/alacak kayıtları, idempotency.
9. Platform Fee & Tax — hizmet bedeli, matrah, KDV kodu/oranı ve yürürlük tarihli kurallar.
10. Payments — ödeme sağlayıcı adaptörleri.
11. Messaging & Localization — sohbet, çeviri, dil tercihleri.
12. Campaigns & Notifications — davet, kampanya, push ve uygulama içi bildirim.
13. Trust & Safety — puanlama, şikâyet, olay kayıtları ve destek.
14. Admin & Dealer — bayi, yükleme onayı, kullanıcı/yolculuk/işlem yönetimi ve raporlar.

### Yönetim paneli

Mobil uygulamadan ayrı, web tabanlı yönetim paneli. Roller: sistem yöneticisi, operasyon, finans, destek ve bayi. Bayi yalnızca kendi yetkili kapsamındaki sürücü ve bakiye yükleme işlemlerini görür. Tarife değişiklikleri yalnızca yetkili kaynaktan alınır, onay ve audit kaydıyla yayımlanır. Yönetici panelinden serbest taksimetre tarifesi veya sürücü bazlı pazarlık fiyatı üretilemez.

## Kritik finans ve ücret kuralları

- Resmi taksi tarifesi kaynak, şehir, araç segmenti ve yürürlük tarihine göre versiyonlanır.
- Tahmini ücret ile taksimetrenin nihai ücreti ayrı alanlarda tutulur.
- Yolculukta esas ücret, yasal taksimetrenin gösterdiği ve ilgili mali cihaz/fiş kaydıyla desteklenen tutardır.
- Taksimetre açılış, mesafe ve zaman bileşenleri geçerli teknik mevzuat ve yüklenmiş tarife parametrelerine göre çalışır; uygulama kendi başına onaysız taksimetre işlevi üstlenmez.
- Cüzdan hareketleri çift taraflı ledger kayıtlarıyla tutulur. Her komut idempotency anahtarı taşır.
- Yetersiz bakiye yeni çağrı kabulünü engeller; aktif yolculuk kesilmez.
- İade, ters kayıtla yapılır; geçmiş ledger satırı silinmez.
- %10 hizmet bedeli ve KDV ayrı satırlarda, tarihçeli ve denetlenebilir saklanır. Tahsilat olayı/matrahı ve vergi uygulaması mali-hukuki onayla kesinleştirilir.
- Bayi yüklemeleri bayi kimliği, sürücü hesabı, zaman damgası ve referans numarasıyla kaydedilir.

## Güvenlik, mevzuat ve mahremiyet

- Sunucu tarafı yetkilendirme; mobil arayüzde rol saklamak yetki kontrolü sayılmaz.
- TLS, güvenli token saklama, kısa ömürlü erişim tokenı ve yenileme tokenı rotasyonu.
- Sürücü belgeleri özel depoda tutulur; herkese açık URL kullanılmaz.
- Konum yalnızca gerekli amaç ve süre boyunca işlenir.
- Finans, tarife değişikliği, rol değişimi, belge inceleme ve yönetici işlemleri audit log'a yazılır.
- Taksi Muayene Yönetmeliği, ilgili yerel UKOME/belediye tarife kararları ve yürürlükteki Taksi Mali Cihaz düzenlemeleri için uyum analizi yapılır.
- Taksi Mali Cihaz ve taksimetre entegrasyonu yalnızca yetkili üretici/sağlayıcı arayüzleri ve gerekli izinlerle ele alınır; cihazın mühür, muayene ve mali belge işlevleri uygulamayla taklit edilmez.

## Ortamlar ve depo disiplini

- `main`: kararlı, gözden geçirilmiş sürüm.
- `architecture/*`, `feature/*`, `fix/*`: kısa ömürlü çalışma dalları.
- `development`, `staging`, `production`: ayrı backend/proje, veritabanı, storage ve secret setleri.
- Pull request + otomatik test olmadan `main`e doğrudan özellik geliştirmesi yapılmaz.
- TAG Taksi'nin paket kimlikleri, imzalama anahtarları, API alan adları ve Cloud projeleri Hero Taksi'den farklı olur.
- Canlı dağıtım ayrı, manuel onaylı iş akışıdır.

## Kalite kapıları

1. Domain/model birim testleri.
2. API sözleşme ve yetkilendirme testleri.
3. Tarife sürümleme, tahmin/nihai ücret ayrımı ve taksimetre tutarı doğrulama testleri.
4. Finansal ledger, tekrar istek, eşzamanlı kesinti ve iade testleri.
5. Çağrı dağıtımı ve yolculuk durum makinesi entegrasyon testleri.
6. GPS, arka plan konum ve push için gerçek Android/iOS cihaz testleri.
7. Erişilebilirlik, üç dil, RTL Arapça ve ekran boyutu testleri.
8. Güvenlik taraması, bağımlılık taraması ve yedek/geri yükleme tatbikatı.

## Karar bekleyen konular

- %10 hizmet bedelinin hangi olayda ve hangi matrah üzerinden tahsil edileceği.
- KDV oranı, belge düzeni ve hizmetin mali/hukuki sınıflandırması.
- Bayi yükleme kanalı ve mutabakat süreci.
- Taksi mali cihaz/taksimetre üreticisiyle yetkili entegrasyon imkânı.
- İptal, bekleme, no-show ve rezervasyon kuralları.
- Şehir/segment bazında tarife verisinin resmi kaynağı ve güncelleme sorumluluğu.

Bu kararlar kesinleşmeden ücret/tahsilat fonksiyonları canlıya açılmaz.
