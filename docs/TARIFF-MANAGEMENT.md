# Resmî taksi tarifesi yönetimi

- Tarife değerleri yalnızca yönetici tarafından `draft` olarak oluşturulur; kaynak referansı HTTPS bağlantısı olmak zorundadır.
- `operations` veya `system_admin` rolü taslağı onaylar ve ayrıca yayımlar.
- Yayınlama transaction ve bölge/araç sınıfı advisory lock ile serileştirilir.
- Yeni tarifenin yürürlük tarihinde önceki tarifenin `effective_until` alanı kapatılır. Geçmiş tarife, kendi geçerlilik bitişine kadar tarihsel sorguda kullanılabilir.
- Bölge kodu ve araç sınıfı ile geçerli tarih aralığına göre yalnızca etkin yayınlanmış tarife döndürülür.
- Tarife tutarları TRY kuruş cinsinden tam sayı olarak saklanır.

## Tahmin ve nihai ücret ayrımı
`POST /v1/tariffs/estimate` yalnızca `kind=estimate`, `binding=false` niteliğinde tahmin üretir. Mesafe/süre tahmini istemciden geldiği sürece bu rakam kesin ücret değildir. Gerçek yolculuk ücreti, yetkili/onaylı taksimetre ile Taxi Financial Device tarafından kaydedilen ve sağlayıcı entegrasyonuyla doğrulanan tutardır. Uygulama kullanıcının pazarlık yapmasına, ücret teklif etmesine veya taksimetre sonucunu elle değiştirmesine izin vermez.

## Operasyonel gereklilik
Tarife kaydı açılırken resmî belediye/UKOME veya yetkili kurum tarife kaynağı ve yürürlük tarihi doğrulanmalıdır. Bu kod herhangi bir şehir için ücret rakamı varsaymaz veya kendiliğinden güncellemez.
