# Telefon OTP ve oturum güvenliği

## OTP
- Telefon numarası E.164 biçiminde doğrulanır.
- Altı haneli kod kriptografik rastgele üretilir; düz metin kod DB'de saklanmaz.
- Kod, challenge ID ve telefonla bağlanmış HMAC-SHA256 özeti olarak tutulur. HMAC anahtarı sunucu secret deposunda bulunur ve en az 32 karakterlik güçlü rastgele değer olmalıdır.
- Kodun süresi sınırlıdır, deneme sayısı sınırlıdır ve başarılı doğrulama tek kullanımlıdır.
- Telefon ve IP bazlı rate limit uygulanmadan OTP endpoint'i yayınlanmamalıdır. DB migration bu rate-limit kayıtlarının saklanacağı yapıyı sağlar.

## Oturum
- Access ve refresh tokenları opak, kriptografik rastgele değerlerdir.
- Veritabanında tokenın kendisi değil SHA-256 özeti tutulur.
- Access token kısa ömürlü, refresh token daha uzun ömürlüdür.
- Refresh kullanımı atomik rotasyonla eski tokenı iptal etmeli, yeni tokenı aynı session family altında üretmelidir.
- Çıkış ve şüpheli kullanımda oturumlar sunucu tarafında iptal edilir.

## Üretim sınırı
Bu PR OTP challenge ve token üretim/özetleme domain yardımcılarını, challenge/rate-limit/session tablolarını sağlar. SMS OTP sağlayıcısı, DB transaction repository, rate-limit enforcement, API endpoint'leri, access-token middleware ve refresh rotasyon servisi henüz bağlanmamıştır. Sağlayıcı bağlantısı olmadan OTP gönderiliyor gibi gösterilmez.
