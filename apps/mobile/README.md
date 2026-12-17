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


## Sürücü TAG Cüzdan bakiyesi

- Sürücü moduna geçildiğinde bakiye `GET /v1/driver/wallet` üzerinden kuruş cinsinden okunur.
- Bakiye ekranda TRY olarak gösterilir.
- Bakiye sıfır veya negatifse uygulama çevrim içi olma isteğini göndermeden önce sürücüyü bilgilendirir; sunucu tarafındaki bakiye kontrolü de aynen uygulanır.
- Bu ekran bakiye görüntüler; bayi yükleme/ödeme işlemi değildir.


## Sürücü TAG Cüzdan hareketleri

- Sürücü bakiyesi ve son beş defter hareketi ayrı API istekleriyle okunur.
- Hareketlerde işlem türü, borç/alacak yönü ve kuruş bazlı tutar gösterilir.
- Hareket geçmişi yüklenemezse bakiye kartı yine gösterilir; eksik geçmiş sahte veriyle doldurulmaz.
