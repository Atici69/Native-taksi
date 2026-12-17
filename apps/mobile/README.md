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
- Authentication, dispatch, payments, wallet and messaging are not connected yet.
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


## Yolculuk içi mesajlaşma

- Yolcu ve sürücü, backend'in aktif atanmış yolculuk için izin verdiği aşamalarda aynı mesaj ekranını açabilir.
- Mesajlar `/v1/rides/:rideId/messages` üzerinden alınır; gönderim idempotency anahtarıyla yapılır.
- Ekran mesaj listesini beş saniyede bir yeniler ve gönderimden sonra sunucu listesini tekrar okur.
- Sunucu çeviri sağlayıcısı hazırsa alıcı diline çevrilmiş metin gösterilir. Çeviri bekliyor/başarısızsa orijinal metin gösterilir ve durum kullanıcıya açıkça belirtilir; uygulama sahte çeviri üretmez.
- Bu mobil ekran gerçek API gateway'ine bağlıdır. Otomatik çeviri kalitesi ve kullanılabilirliği backend'de onaylı bir TranslationProvider yapılandırılmasına bağlıdır.


## Yolcu yolculuk dökümünde hizmet bedeli

- Tamamlanmış yolculuk detayından gelen doğrulanmış taksimetre ücreti ayrı satırda gösterilir.
- Backend'in etkin hizmet bedeli snapshot'ı varsa bedel, KDV tutarı ve hizmet bedeli toplamı ayrıca gösterilir.
- Hizmet bedeli pasifse veya snapshot yoksa yolcu ekranında bu satırlar gösterilmez.
- Bu ekran yalnızca sunucunun kayıtlarını gösterir; tahsilat yapmaz ve taksimetre tutarına hizmet bedeli eklemez.


## Sistem yöneticisi hizmet bedeli kontrolü

- `/v1/me` yanıtında `system_admin` rolü bulunan kullanıcıya yönetim simgesi gösterilir; yolcu/sürücü hesapları bu ekranı görmez.
- Yönetim ekranı backend ayarını okur ve aktif/pasif, TL tutarı, KDV oranı ve zorunlu değişiklik nedeni alanlarını sunar.
- Tutar kuruşa, KDV oranı basis point değerine kayan nokta kullanmadan çevrilir.
- Sunucunun hesaplama önizlemesi ekranda gösterilir; kayıt backend audit kaydıyla yapılır.
- Bu ekran ücret tahsil etmez. Kart/nakit/TAG Cüzdan tahsilatı ayrı ödeme entegrasyonu gerektirir.


## Uygulama içi bildirim kutusu

- Kimliği doğrulanmış kullanıcı `/v1/notifications` üzerinden kendi bildirim kutusunu görür.
- Üst menüde okunmamış bildirim sayısı gösterilir; bildirim seçildiğinde `/v1/notifications/:id/read` çağrısı yapılır.
- Gelen kutusu uygulama açıkken 30 saniyede bir yenilenir; uygulama arka plana geçtiğinde polling durur.
- Bu özellik uygulama içi bildirim kutusudur; FCM/APNs push teslimatı veya SMS/e-posta sağlayıcısı entegrasyonu değildir.
- Bilinmeyen bildirim şablonları uydurulmaz; şablon anahtarı okunabilir biçimde gösterilir. Şu an bilinen `ride.request.new` anahtarı çevrilir.


## Yolculuk geçmişi

- Yolcu veya sürücü, alt gezinmedeki Yolculuklar sekmesinden yalnızca kendi katılımcısı olduğu yolculukları backend `GET /v1/rides` üzerinden görüntüler.
- Yolculuk durumu, tarih, alım/varış koordinatları ve varsa doğrulanmış taksimetre tutarı gösterilir.
- Yolcu hizmet bedeli snapshot'ı varsa taksimetre ücretinden ayrı şekilde görüntülenir.
- Bu ekran sürücü kazancını hesaplamaz; sürücü platform kesintisi ve mutabakatı ayrı finansal modül gerektirir.


## Sürücü arka plan konum akışı

- Sürücü çevrim içi olmadan önce konum izninin `always` düzeyinde olması gerekir; yalnızca uygulama kullanılırken izni yeterli değildir.
- Android'de Geolocator foreground location service kalıcı bir bildirim ve wake lock ile çalışır.
- iOS'ta `UIBackgroundModes=location`, Always usage açıklamaları ve `allowBackgroundLocationUpdates` etkinleştirilir.
- Android manifestinde background location, location foreground service, notification ve wake lock izinleri tanımlanır.
- Kullanıcı açık bilgilendirme ekranını kabul etmeden sürücü çevrim içi olamaz. İzin eksikse uygulama sistem ayarlarına yönlendirme sunar.
- Konum stream'i hata verirse sürücü güvenli şekilde çevrim dışı alınır; kullanıcı elle çevrim dışı olduğunda stream kapatılır.
