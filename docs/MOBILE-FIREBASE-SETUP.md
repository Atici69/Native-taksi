# TAG Taksi Firebase mobil bildirim kurulumu

Mobil uygulama Firebase yapılandırması verilmediğinde normal şekilde açılır; push özelliği sessizce devre dışı kalır. Gerçek bildirim için Android ve iOS uygulamaları aynı Firebase projesine kaydedilmelidir.

## Flutter derleme değişkenleri

Firebase proje bilgileri derleme sırasında Dart define olarak verilir:

- `FIREBASE_API_KEY`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_MESSAGING_SENDER_ID`
- `FIREBASE_ANDROID_APP_ID`
- `FIREBASE_IOS_APP_ID`
- `FIREBASE_IOS_BUNDLE_ID`

Android için örnek derleme komutu:

```bash
cd apps/mobile
flutter build apk --release \
  --dart-define=API_BASE_URL=https://api.example.com \
  --dart-define=FIREBASE_API_KEY=... \
  --dart-define=FIREBASE_PROJECT_ID=... \
  --dart-define=FIREBASE_MESSAGING_SENDER_ID=... \
  --dart-define=FIREBASE_ANDROID_APP_ID=...
```

iOS derlemesinde aynı ortak değerlerle birlikte iOS App ID ve Xcode'daki gerçek Bundle ID verilmelidir. Bundle ID, Firebase Console'da kayıtlı iOS uygulamasıyla birebir aynı olmalıdır. Değerleri kaynak koda veya Git'e yazmayın.

## Sunucu

API sunucusuna `FCM_SERVICE_ACCOUNT_JSON` korumalı ortam sırrı olarak eklenir. Bu JSON yalnızca sunucuda bulunmalıdır; mobil uygulamaya veya Git deposuna kesinlikle eklenmez.

Migration `0021_device_push_tokens.sql` uygulanmalı ve Firebase servis hesabına FCM gönderme izni verilmelidir.

## Platform gereksinimleri

- Android bildirim izni Android 13 ve üzerindeki sürümlerde kullanıcıdan istenir.
- iOS için Firebase Console'da APNs authentication key/certificate yapılandırılmalı; Apple Developer tarafında Push Notifications capability etkinleştirilmelidir.
- iOS uygulama kimliği, Bundle ID ve APNs ortamı aynı uygulama kaydıyla eşleşmelidir.
- CI, Firebase proje bilgileri olmadan analiz/test ve imzasız derleme yapabilir; bu, gerçek push teslimat testi değildir.

## Uygulama davranışı

- Kullanıcı oturum açtıktan sonra işletim sistemi bildirim izni istenir.
- FCM cihaz tokenı yalnızca authenticated API üzerinden kullanıcı hesabına kaydedilir.
- Token yenilenince eski token iptal edilir ve yenisi kaydedilir.
- Oturum kapatılırken mevcut token sunucudan iptal edilmeye çalışılır; sunucu erişilemese de yerel oturum temizlenir.
- Uygulama açıkken veya bildirimden geri dönüldüğünde bildirim kutusu yenilenir.
