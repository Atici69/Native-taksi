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

## Yolcu hizmet bedeli ayarları

- Yolcu hizmet bedeli ayrı bir modüldür; kurulumda **pasif** başlar.
- Başlangıç bedeli 2.000 kuruştur. KDV oranı varsayılan olarak 0'dır ve modül etkinleştirilmeden önce yetkili yönetici tarafından yapılandırılmalıdır.
- `GET /v1/admin/passenger-service-fee` ayar ve hesaplama önizlemesini; `PATCH /v1/admin/passenger-service-fee` etkinlik, tutar, KDV oranı ve değişiklik gerekçesini yönetir.
- Bu uçlara yalnızca `system_admin` rolü erişebilir. İlk yönetici rolü, güvenilir operasyon sorumlusu tarafından veritabanında kontrollü ve parametreli işlemle atanmalıdır; herkese açık yönetici oluşturma ucu yoktur.
- Her değişiklik sürüm numarasıyla ve audit kaydıyla saklanır. Yeni yolculuk, ayar satırını kilitleyerek o andaki sürümü ve kuruş bazlı tutarları değiştirilemez yolculuk anlık görüntüsüne yazar.
- Ayar sonradan pasif yapılsa veya değiştirilse bile eski yolculukların ücret anlık görüntüsü değişmez.
- Bu PR ücretin hesaplanması ve saklanmasını sağlar; karttan tahsilat, nakit mutabakatı, TAG Cüzdan tahsilatı ve e-belge entegrasyonu içermez. Bunlar tamamlanmadan canlı tahsilat yapılmış kabul edilmez.


