# Yolculuk yaşam döngüsü

## Akış
1. Yolcu çağrı oluşturur (`requested`).
2. Yakın sürücülere teklif gider; ilk geçerli kabul (`accepted`) kazanır.
3. Sürücü pickup noktasına yaklaşır. `POST /v1/rides/{id}/arrived` yalnızca atanmış sürücünün taze GPS konumu pickup noktasına 200 metre veya daha yakınsa `driver_arrived` yapar.
4. `POST /v1/rides/{id}/start` yalnızca `driver_arrived` durumunda ve araç için aktif/onaylı meter device kaydı varsa `in_progress` yapar. Fiziksel taksimetre/Taxi Financial Device sürücü tarafından mevzuata uygun şekilde başlatılmalıdır; uygulama taksimetreyi taklit etmez.
5. Yolculuk tamamlanması yalnızca meter provider imzalı kanıtı doğrulandığında yapılır; manuel fare girişi yoktur.
6. Yolcu veya atanmış sürücü, yolculuk başlamadan önce iptal edebilir. İptal nedeni audit/event kaydına eklenir.

## API
- `GET /v1/rides` — authenticated kullanıcının yolculuk geçmişi.
- `GET /v1/rides/{rideId}` — yalnızca yolculuk katılımcıları.
- `POST /v1/rides/{rideId}/arrived` — sürücü, `Idempotency-Key` zorunlu.
- `POST /v1/rides/{rideId}/start` — sürücü, `Idempotency-Key` zorunlu.
- `POST /v1/rides/{rideId}/cancel` — katılımcı, gerekçe ve `Idempotency-Key` zorunlu.
- `POST /v1/rides/{rideId}/meter-completion` — yalnızca provider verifier bağlıysa.

## Kısıtlar
- Her durum geçişi transaction içinde kilitlenir, `ride_events` ve audit event ekler.
- İdempotency anahtarları tekrar isteklerin ikinci kez uygulanmasını engeller.
- Aktif yolculuk sırasında iptal veya çevrim dışı olma bu akışta kabul edilmez.
- İptal ücreti/ceza kuralı uygulanmamıştır; ticari ve hukuki politika netleşmeden ücret tahsil edilmez.
