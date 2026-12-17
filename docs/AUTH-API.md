# Kimlik doğrulama API sözleşmesi

## Hazır endpoint'ler
- `POST /v1/auth/otp/request`: E.164 telefon ve isteğe bağlı `tr/en/ar` dili alır; 6 haneli OTP'yi SMS sağlayıcısına gönderir; istemciye yalnızca challenge kimliği ve sona erme zamanını döndürür.
- `POST /v1/auth/otp/verify`: challenge, telefon ve kodu doğrular; başarıda passenger rolü ve opak access/refresh token üretir.
- `POST /v1/auth/refresh`: refresh token'ı atomik biçimde döndürür; eski refresh ve önceki access token'ları iptal eder.
- `GET /v1/me`: Bearer access token üzerinden kullanıcı ve rollerini döndürür.
- `POST /v1/auth/logout`: oturum ailesini sunucu tarafında iptal eder.

## Güvenlik
- OTP düz metni DB'ye yazılmaz; challenge/telefon bağlamında HMAC-SHA256 özeti saklanır.
- İstek ve doğrulama limitleri 15 dakikalık pencerede HMAC ile hash'lenmiş telefon ve IP bazında uygulanır.
- Challenge beş hatalı denemede kilitlenir ve tek kullanımlıdır.
- Access/refresh tokenlar kriptografik rastgele opak değerlerdir; DB yalnızca SHA-256 özetlerini tutar.
- Refresh token rotasyonu transaction ve satır kilidiyle yapılır; eski token tekrar kullanılamaz.
- SMS gönderimi başarısız olursa challenge geçersiz kılınır; sağlayıcı hata ayrıntısı API yanıtına sızdırılmaz.
- IP adresi `request.ip` üzerinden alınır; Fastify `trustProxy=false` varsayılanıyla istemci `X-Forwarded-For` değerine güvenilmez.

## Bilinçli entegrasyon sınırı
`AuthService` ve Fastify route'ları SMS sağlayıcı arayüzü üzerinden enjekte edilir. SMS firması/hesabı ve gizli anahtarları henüz seçilmediği için `server.ts` bunları otomatik etkinleştirmez. Gerçek sağlayıcı adaptörü, secret yönetimi ve gönderim teslimat testi tamamlanmadan OTP endpoint'leri canlı API'de açılmamalıdır. Girişte varsayılan rol passenger'dır; sürücü rolü yalnızca ayrı başvuru ve onay akışından verilir.
