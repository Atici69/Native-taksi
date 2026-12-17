# Bayi yönetimi ve cüzdan görünümü

- Operations/system_admin bayi hesabına yalnızca onaylı sürücü atayabilir; aktif atama aynı dealer/driver çifti için tekildir.
- Atama tekrarlandığında mevcut aktif assignment döndürülür; yeni kayıt açılmaz.
- Assignment iptali audit kaydı üretir ve sonraki bayi yüklemelerini engeller.
- Bayi yalnızca kendi atanmış sürücülerini, onaylı araç plakasını ve sürücü cüzdan bakiyesini görebilir.
- Bayi kendi `dealer_clearing` bakiyesini; sürücü kendi `driver_available` bakiyesini görüntüler.
- Ledger geçmişi hesap sahibi tarafından görülebilir; bayi, sürücü ledger'ını yalnızca aktif assignment varken okuyabilir.
- TRY kuruş cinsinden tutarlar ve append-only journal kayıtları döndürülür; geçmiş satırlar değiştirilemez/silinemez.
- Bayi top-up işlemi, dealer clearing hesabından driver available hesabına çift taraflı defter kaydı oluşturur.

## Hizmet bedeli
%10 + KDV kuralı henüz bir top-up veya yolculuk işlemine uygulanmamıştır. Hangi tutar üzerinden, hangi olayda ve kimin hesabından tahsil edileceği kesinleşmeden ledger'a ücret kaydı yazılmaz. Yolcunun taksimetre ücreti TAG komisyon matrahı değildir.
