# TAG Taksi — Mimari Karar Kaydı

## Amaç ve sınırlar

TAG Taksi, tek mobil uygulamada yolcu ve sürücü modlarını sunan, InDrive tarzı teklif/kabul akışına sahip bağımsız bir ulaşım pazaryeridir.

**Kesin izolasyon kuralı:** Bu depo yalnızca `Atici69/Native-taksi` içinde geliştirilir. Hero Taksi (`Atici69/hoptaksi`) deposuna, veritabanına, API uçlarına, bulut kaynaklarına, sırlarına veya dağıtım iş akışlarına değişiklik yapılmaz. Hero Taksi yalnızca ürün gereksinimlerini karşılaştırmak için işlevsel referanstır; kod, kimlik bilgisi, veri veya dağıtım kopyalanmaz.

## Ürün kararları

- Tek uygulama, tek kullanıcı hesabı; kullanıcı yolcu ve sürücü rollerini aynı hesapta etkinleştirebilir.
- Yolcu ve sürücü deneyimleri ayrı gezinme akışlarıdır; rol değiştirme açık ve güvenlidir.
- Yolculuk fiyatı teklif/karşı teklif ve tarafların açık kabulüyle belirlenir.
- Sürücü, yetkili bayi kanalıyla ön ödemeli TAG Cüzdan bakiyesi yükler.
- Platform hizmet bedeli ve buna ilişkin KDV, sürücünün TAG Cüzdan bakiyesinden tahsil edilir; yolcuya yapılan yolculuk ödemesiyle karıştırılmaz.
- Üzerinde anlaşılan ticari oran: %10 hizmet bedeli + yürürlükteki KDV. Tahsilatın hangi olayda ve hangi matrah üzerinden yapılacağı, muhasebe/hukuk onayıyla yapılandırılabilir bir politika olarak uygulanır; oran veya vergi kodu uygulama içine sabit yazılmaz.
- Bakiye yetersizliği yeni yolculuk kabulünü engeller; devam eden yolculuk kesilmez.
- Türkçe, İngilizce ve Arapça ilk dil kapsamıdır.
- Hero Taksi'deki işlevsel kapsam hedeflenir; ancak TAG Taksi bağımsız tasarlanır ve doğrulanır.

## Önerilen teknoloji mimarisi

### Mobil istemci

**Flutter (Dart)** ile tek kod tabanından Android ve iOS uygulaması. Flutter, WebView içine site koymak değildir; arayüzü kendi render motoruyla çizer ve cihaz özelliklerine platform kanalları/yerel eklentiler üzerinden erişir. GPS, arka plan konum, push bildirimleri, harita, kamera/belge yükleme, güvenli depolama ve deep link davranışları gerçek cihazlarda ayrıca doğrulanır.

Uygulama modülleri:
- Kimlik, oturum ve rol seçimi
- Yolcu ana sayfası, konum seçimi, teklif oluşturma
- Sürücü ana sayfası, çevrimiçi/çevrimdışı, teklif akışı
- Teklif/karşı teklif ve anlaşma
- Canlı yolculuk ve rota
- Rezervasyonlar ve geçmiş
- TAG Cüzdan, yükleme ve işlem dökümü
- Bildirimler, sohbet ve çeviri
- Profil, belgeler, puanlama, destek ve güvenlik

### Sunucu

Başlangıçta **modüler monolit**: tek dağıtılabilir API, ancak sınırları net modüller. Erken aşamada mikroservis karmaşıklığına girilmez.

- API: REST/JSON; canlı olaylar için WebSocket
- Veritabanı: PostgreSQL; konum/mesafe sorguları için PostGIS
- Geçici durum ve hız: Redis (eşleşme, kısa ömürlü konum, rate limit)
- Arka plan işleri: kuyruk tabanlı bildirim, çeviri, belge tarama ve mutabakat
- Dosyalar: özel object storage; kısa ömürlü imzalı erişim
- Push: FCM ve APNs
- Gözlemlenebilirlik: merkezi yapılandırılmış log, hata izleme, metrik ve denetim kayıtları

Sunucu modülleri:
1. Identity & Access — hesap, telefon/e-posta doğrulama, oturum, rol ve izinler.
2. Passenger & Driver — profil, sürücü başvurusu, araç ve belge incelemesi.
3. Dispatch & Matching — yakın sürücü bulma, uygunluk ve teklif dağıtımı.
4. Ride & Negotiation — teklif, karşı teklif, kabul, rezervasyon, durum makinesi, iptal.
5. Location — konum güncellemeleri, paylaşım izinleri, canlı yolculuk.
6. Wallet & Ledger — değiştirilemez muhasebe defteri, bayi yüklemesi, borç/alacak kayıtları, idempotency.
7. Pricing & Tax — hizmet bedeli, matrah, KDV kodu/oranı ve yürürlük tarihli kurallar.
8. Payments — ödeme sağlayıcı adaptörleri; iyzico entegrasyonu ayrı adaptör olarak.
9. Messaging & Localization — sohbet, çeviri, dil tercihleri.
10. Campaigns & Notifications — davet, kampanya, push ve uygulama içi bildirim.
11. Trust & Safety — puanlama, şikâyet, olay kayıtları ve destek.
12. Admin & Dealer — bayi, yükleme onayı, kullanıcı/yolculuk/işlem yönetimi ve raporlar.

### Yönetim paneli

Mobil uygulamadan ayrı, web tabanlı yönetim paneli. Roller: sistem yöneticisi, operasyon, finans, destek ve bayi. Bayi yalnızca kendi yetkili kapsamındaki sürücü ve bakiye yükleme işlemlerini görür. Kritik finansal işlemler denetlenebilir ve gerektiğinde çift onaylı olur.

## Kritik finans kuralları

- Cüzdan bakiyesi yalnızca bakiye alanını değiştirerek değil, çift taraflı ledger kayıtlarıyla hesaplanır.
- Her finansal komut idempotency anahtarı taşır; tekrar gelen istek ikinci kez kesinti/yükleme yapmaz.
- Bakiye kontrolü ve tahsilat tek veritabanı işlemi/atomik işlem sınırında yapılır.
- Yetersiz bakiye yeni iş kabulünü engeller; aktif yolculuk ortasında sürücü veya yolcu yarı yolda bırakılmaz.
- İade, ters kayıtla yapılır; geçmiş ledger satırı silinmez.
- %10 hizmet bedeli ve KDV; ayrı satırlarda, tarihçeli ve denetlenebilir saklanır. Vergi oranı ve belge düzeni mali müşavir/hukuk onayıyla yapılandırılır.
- Bayi yüklemeleri ödeme kanıtı, bayi kimliği, sürücü hesabı, zaman damgası ve referans numarasıyla kaydedilir.

## Güvenlik ve mahremiyet

- Sunucu tarafı yetkilendirme; mobil arayüzde rol saklamak yetki kontrolü sayılmaz.
- TLS, güvenli token saklama, kısa ömürlü erişim tokenı ve yenileme tokenı rotasyonu.
- Parolalar güçlü, güncel parola türetme algoritmasıyla hash'lenir; sırlar kaynak koda yazılmaz.
- Sürücü belgeleri özel depoda tutulur; herkese açık URL kullanılmaz.
- Konum yalnızca gerekli amaç ve süre boyunca işlenir; rol/izin ve saklama politikaları uygulanır.
- Finans, rol değişimi, belge inceleme ve yönetici işlemleri audit log'a yazılır.
- OWASP MASVS/MSTG ve API güvenlik kontrolleri test planına alınır.

## Ortamlar ve depo disiplini

- `main`: kararlı, gözden geçirilmiş sürüm.
- `architecture/*`, `feature/*`, `fix/*`: kısa ömürlü çalışma dalları.
- `development`, `staging`, `production`: ayrı backend/proje, veritabanı, storage ve secret setleri.
- Pull request + otomatik test olmadan `main`e doğrudan özellik geliştirmesi yapılmaz.
- TAG Taksi'nin paket kimlikleri, imzalama anahtarları, API alan adları ve Cloud projeleri Hero Taksi'den farklı olur.
- CI ilk aşamada statik analiz, birim test, API testleri ve Android/iOS derleme doğrulaması çalıştırır. Canlı dağıtım ayrı, manuel onaylı iş akışıdır.

## Kalite kapıları

1. Domain/model birim testleri.
2. API sözleşme ve yetkilendirme testleri.
3. Finansal ledger, tekrar istek, eşzamanlı kesinti ve iade testleri.
4. Teklif/karşı teklif ve yolculuk durum makinesi entegrasyon testleri.
5. GPS, arka plan konum ve push için gerçek Android/iOS cihaz testleri.
6. Erişilebilirlik, üç dil, RTL Arapça ve ekran boyutu testleri.
7. Güvenlik taraması, bağımlılık taraması ve yedek/geri yükleme tatbikatı.

## Karar bekleyen ürün/mali konular

- %10 hizmet bedelinin hangi olayda (ör. yolculuk tamamlandığında) ve hangi tutar üzerinden hesaplanacağı.
- KDV oranı, fatura/e-belge düzeni ve hizmetin hukuki/mali sınıflandırması.
- Sürücü yükleme kanalı ve bayi tahsilat mutabakat süreci.
- Nakit/kart/uygulama içi yolculuk ödemelerinin kapsamı.
- İptal, no-show, itiraz ve ters kayıt kuralları.
- Sürücü belge/araç şartları, şehir ve hizmet alanı kuralları.

Bu kararlar kesinleşmeden finansal kesinti canlıya açılmaz.
