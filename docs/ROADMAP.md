# TAG Taksi — Uygulama Yol Haritası

## Faz 0 — Mimari ve ürün kararları
- [x] Bağımsız repo ve izolasyon ilkesi
- [x] Tek uygulama / iki rol ürün yaklaşımı
- [x] Native istemci + bağımsız backend + yönetim paneli mimarisi
- [ ] Hero Taksi işlevsel kapsamına göre ayrıntılı özellik matrisi
- [ ] Hizmet bedeli matrahı/tetikleyicisi, KDV ve bayi kuralları
- [ ] Marka, paket kimlikleri, alan adları ve uygulama mağazası hesapları

## Faz 1 — Güvenli temel
- Flutter Android/iOS iskeleti
- Backend modüler monolit iskeleti
- PostgreSQL/PostGIS, Redis, dosya deposu ve ortam ayrımı
- CI, lint, test, secret yönetimi ve loglama
- Kimlik, hesap ve rol modeli

## Faz 2 — Yolculuk çekirdeği
- Yolcu konum seçimi ve talep oluşturma
- Sürücü çevrimiçi durumu ve konum akışı
- Yakın sürücü eşleştirme
- Teklif/karşı teklif, kabul ve zaman aşımı
- Yolculuk durum makinesi, canlı takip ve rezervasyon
- İptal, no-show, itiraz ve güvenli tamamlanma

## Faz 3 — Finans ve bayi
- TAG Cüzdan ledger
- Bayi paneli ve yükleme/mutabakat
- Hizmet bedeli ve KDV hesaplama
- Yetersiz bakiye kuralları ve aktif yolculuğu koruma
- Ödeme sağlayıcı adaptörleri ve iyzico (gereksinim kesinleşince)

## Faz 4 — Operasyonel özellikler
- Sürücü başvurusu, belge ve araç onayı
- Sohbet, arama ve otomatik çeviri
- Bildirim, kampanya ve davet sistemi
- Puanlama, destek, şikâyet ve admin raporları
- Türkçe/İngilizce/Arapça, RTL doğrulaması

## Faz 5 — Doğrulama ve yayın hazırlığı
- Birim, entegrasyon, uçtan uca ve güvenlik testleri
- Gerçek cihaz GPS/push/arka plan testleri
- Yük, kesinti, yedek ve geri yükleme testleri
- Kapalı beta, pilot bölge, mağaza hazırlığı
- Canlıya geçiş için ayrı onay ve geri dönüş planı

## Yayın engelleri
- Mali/hukuki model onayı olmadan cüzdan kesintisi canlıya açılmaz.
- Gerçek cihaz konum ve bildirim testleri geçmeden sürücü kabul akışı canlıya açılmaz.
- Hero Taksi'den veri veya servis bağımlılığı oluşturulmaz.
