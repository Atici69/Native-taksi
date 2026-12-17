# TAG Taksi API

Independent backend starter for the TAG Taksi platform.

## Requirements

- Node.js 22+
- PostgreSQL with PostGIS for upcoming location features

## Local development

```sh
npm install
cp .env.example .env
npm run dev
```

Set `DATABASE_URL` to a PostgreSQL connection string in the process environment. Do not commit real credentials.

## Endpoints

- `GET /health/live`: process liveness; does not depend on the database.
- `GET /health/ready`: readiness; returns HTTP 503 until a database pool is configured and reachable.

## Current scope

This is an API foundation only. Authentication, user/driver approval, dispatch, trip persistence, wallet/ledger, and meter-device integrations are not implemented yet. No endpoint accepts a user-supplied fare or simulates a certified taximeter. Production deployment is blocked until database migrations, authentication, authorization, observability, and security tests are implemented.

## Telefonla giriş ve SMS ağ geçidi

OTP uçları yalnızca `OTP_HMAC_SECRET`, `SMS_GATEWAY_URL` ve `SMS_GATEWAY_TOKEN` birlikte yapılandırıldığında kaydedilir. Üretim ortamında bu üç ayar zorunludur. Gerçek değerleri depoya yazmayın; dağıtım ortamının secret yönetiminde saklayın.

TAG Taksi, SMS sağlayıcısına özel SDK'ya bağlanmak yerine HTTPS tabanlı bir ağ geçidi sözleşmesi kullanır. Ağ geçidi şu isteği kabul etmelidir:

- HTTP yöntemi: `POST`
- Kimlik doğrulama: `Authorization: Bearer <gateway-token>`
- JSON gövdesi: `recipientPhoneE164`, `code`, `expiresInSeconds`, `language`
- Başarılı teslimat: herhangi bir 2xx HTTP yanıtı
- Başarısız teslimat: 2xx dışındaki yanıt; OTP isteği başarısız sayılır ve oluşturulan challenge geçersizleştirilir.

Ağ geçidi telefon numarasını ve OTP kodunu loglamamalı; sağlayıcının güvenlik, KVKK ve Türkiye SMS gönderim gerekliliklerine uygun olmalıdır. Gerçek sağlayıcı hesabı ve ağ geçidi URL'si yapılandırılmadan SMS teslimatı çalışır kabul edilmez.

Yapılandırma eksikse geliştirme ortamında OTP rotaları kaydedilmez. Üretim ortamı eksik OTP/SMS ayarlarıyla başlatılamaz.
