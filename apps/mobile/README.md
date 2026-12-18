# TAG Taksi mobile app

Native Flutter application shell for the single-app passenger/driver experience.

## Requirements
- Flutter stable (Dart SDK constraint is declared in `pubspec.yaml`).
- Android Studio / Android SDK for Android builds.
- Xcode on macOS for iOS builds.

## Run
```sh
cd apps/mobile
flutter pub get
flutter analyze
flutter test
flutter run
```

## Current implementation boundary
- Native Flutter UI; no WebView wrapper.
- Passenger/driver mode switch and initial home screens.
- Runtime Turkish, English and Arabic localization with Arabic right-to-left layout.
- Driver online/offline control is currently local UI state only.
- Native foreground GPS permission and current-position retrieval are implemented; live map rendering and backend location streaming are not connected yet.
- Phone OTP authentication, passenger ride requests, driver dispatch/lifecycle, and passenger TAG Wallet balance/history use authenticated API contracts in feature branches. Real SMS, payment top-up/settlement, push delivery and translation providers still require external configuration.
- The app does not calculate or emulate a certified taximeter fare. Actual fare must come from a compliant, approved taximeter / taxi financial device integration.


## API istemcisi

- Native API istemcisi `lib/data/tag_api_client.dart` içindedir.
- Access/refresh tokenları Android Keystore/iOS Keychain tabanlı `flutter_secure_storage` ile saklanır; SharedPreferences veya düz metin dosyası kullanılmaz.
- API adresi build sırasında `--dart-define=API_BASE_URL=https://api.example.tld` ile verilmelidir. Üretim dışı HTTP yalnızca `localhost`/Android emulator `10.0.2.2` için kabul edilir.
- İsteklerde bearer token, idempotency key ve JSON hata kodu yönetimi bulunur.
- OTP, refresh ve provider-dependent endpoint'ler backend SMS/translation/storage adapter'ları bağlanana kadar canlı işlev olarak kabul edilmemelidir.
- Bu PR API istemci katmanını ve secure storage'ı ekler; mevcut ekranlar henüz bu client'a bağlanmış değildir. Gerçek kullanıcı akışı ve ekran entegrasyonu ayrı PR'dır.


## Oturum açma

- Uygulama, `--dart-define=API_BASE_URL=https://api.your-domain.tld` ile verilen TAG Taksi API adresi olmadan ana ekrana geçmez.
- Telefonla OTP doğrulaması zorunludur; erişim ve yenileme anahtarları güvenli cihaz depolamasında saklanır.
- Uygulama açılırken mevcut oturum sunucuda doğrulanır; erişim anahtarı süresi dolmuşsa yenileme akışı denenir.
- Gerçek SMS girişi için backend'de OTP/SMS ağ geçidi ayarları da yapılandırılmış olmalıdır. Sunucu veya SMS sağlayıcısı hazır değilse giriş başarılıymış gibi gösterilmez.
- Giriş ekranı Türkçe, İngilizce ve Arapça dil seçeneklerini destekler.


## Yolcu taksi çağrısı

- Yolcu, konum kullanım açıklamasını onayladıktan sonra cihazın güncel GPS koordinatı sunucuya gönderilir.
- Çağrı, sunucu tarafında idempotency anahtarıyla oluşturulur; uygulama taksimetre ücreti hesaplamaz.
- Bu ilk entegrasyon yalnızca alım konumunu gönderir. Varış noktası seçimi, canlı harita ve sürücü yaklaşma takibi ayrı geliştirme adımlarıdır.


## Sürücü çevrim içi durumu ve konum

- Sürücü çevrim içi olmadan önce konum paylaşım açıklamasını onaylar, onaylı aracını seçer ve güncel GPS konumunu sunucuya gönderir.
- Çevrim içiyken ön planda 10 saniyede bir konum güncellenir.
- Konum alınamazsa veya uygulama arka plana geçerse sürücü güvenli biçimde çevrim dışına alınır. Bu sürüm arka plan GPS hizmeti iddiasında bulunmaz.
- Sunucu; araç onayı, aktif araç ve pozitif TAG Cüzdan bakiyesini ayrıca denetler.


## Sürücü yolculuk teklifleri

- Sürücü çevrim içiyken aktif teklifler sunucudan 5 saniyede bir yenilenir; sürücü ayrıca elle yenileyebilir.
- Teklifte alım noktasına uzaklık gösterilir. Uygulama teklif ekranında tahmini tutarı taksimetre ücreti gibi sunmaz.
- Kabul işlemi backend'e idempotency anahtarıyla gönderilir; kabulü sunucu onaylamadan uygulama başarılı göstermez.


## Sürücü aktif yolculuk adımları

- Teklif kabul edilince aktif yolculuk kartı açılır.
- Sürücü alım noktasına vardığını sunucuya bildirir ve ardından yolculuğu başlatır.
- Uygulama taksimetre ücreti üretmez veya elle tamamlanmış ücret kabul etmez. Yolculuğun tamamlanması, doğrulanmış taksimetre cihazı entegrasyonu ve imzalı ölçüm kaydı hazır olana kadar kapalıdır.


## Yolcu yolculuk durumu

- Çağrı oluşturulduktan sonra uygulama yolculuk durumunu sunucudan 5 saniyede bir yeniler.
- Yolcu talep, sürücü kabulü, sürücü varışı, yolculuk başlangıcı, tamamlanma ve iptal durumlarını sunucu yanıtına göre görür.
- Devam eden bir yolculuk varken ikinci çağrı oluşturulması engellenir.
- Yolcu, talep aşamasındaki çağrıyı uygulama üzerinden iptal edebilir.
- Uygulama ücret tahmini veya taksimetre tutarı üretmez.


## Yolcu varış noktası ve harita sağlayıcısı

- Yolcu çağrı akışında cihaz GPS'i alım noktası olarak kullanılır; kullanıcı isterse haritaya dokunarak ayrı bir varış koordinatı seçebilir.
- Varış koordinatı seçilmezse çağrı mevcut backend sözleşmesine uygun biçimde yalnızca alım koordinatıyla gönderilir.
- Harita, FlutterMap/latlong2 ile yerel Flutter bileşeni olarak çizilir; WebView kullanılmaz.
- Harita döşemeleri kendiliğinden üçüncü taraf sunucudan çekilmez. Derleme sırasında lisans ve kullanım şartları TAG Taksi tarafından onaylanmış bir sağlayıcı için HTTPS `MAP_TILE_URL_TEMPLATE`, gerçek Android/iOS uygulama kimliği olan `MAP_USER_AGENT_PACKAGE` ve o sağlayıcıya ait doğru `MAP_ATTRIBUTION` verilmelidir. Eksik veya HTTPS olmayan ayarlarda harita yüklenmez.
- Bu değerler yoksa kullanıcıya harita yapılandırmasının eksik olduğu açıkça gösterilir; sahte harita veya sahte adres üretilmez. Bu sürüm koordinat seçimini destekler; adres arama/ters geocoding ve rota çizimi henüz dahil değildir.

- Sürücü çevrim içiyken son başarılı ön plan GPS koordinatı harita önizlemesinde gösterilir; konum güncellemesi geldikçe işaretçi yenilenir. Sürücü çevrim dışı olduğunda bu işaretçi temizlenir. Bu özellik arka plan konum takibi değildir.


## Passenger TAG Wallet

- The passenger wallet screen reads the authenticated passenger's balance and recent ledger entries from the API in integer kuruş.
- The passenger wallet account is distinct from the driver's operating wallet and from the official taximeter fare.
- Wallet top-up is intentionally unavailable until a licensed payment/e-money provider, merchant credentials, settlement/reconciliation and legal/tax review are completed. The app does not display a fake top-up success or invent a wallet credit.
