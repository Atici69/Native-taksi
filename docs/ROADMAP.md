# TAG Taksi — Uygulama Yol Haritası

## Faz 0 — Mimari ve ürün kararları
- [x] Bağımsız repo ve izolasyon ilkesi
- [x] Tek uygulama / iki rol yaklaşımı
- [x] Pazarlık/teklif modelinin kapsam dışına çıkarılması
- [x] Taksimetre ve resmi tarife esaslı ücret yaklaşımı
- [ ] Şehir/segment bazında resmi tarife veri kaynağı
- [ ] Taksimetre/Taksi Mali Cihaz üreticileriyle entegrasyon ve izin analizi
- [ ] Hizmet bedeli matrahı/tetikleyicisi, KDV ve bayi kuralları
- [ ] TAG marka ve uygulama mağazası kimlikleri

## Faz 1 — Güvenli temel
- Flutter Android/iOS iskeleti
- Backend modüler monolit iskeleti
- PostgreSQL/PostGIS, Redis, dosya deposu ve ortam ayrımı
- CI, lint, test, secret yönetimi ve loglama
- Kimlik, hesap ve rol modeli

## Faz 2 — Taksi çağırma çekirdeği
- Yolcu konum seçimi ve taksi çağrısı
- Sürücü çevrimiçi durumu ve konum akışı
- Yakın ve uygun ticari taksiyi eşleştirme
- Çağrı kabul/ret ve zaman aşımı
- Yolculuk durum makinesi, canlı takip ve rezervasyon
- İptal, bekleme ve no-show kuralları
- Resmi tarife verisiyle yalnızca tahmini ücret gösterimi

## Faz 3 — Taksimetre ve mali cihaz uyumu
- Taksimetre/taksi mali cihaz üretici entegrasyon araştırması
- Yetkili API/SDK ve cihaz kimliği doğrulama
- Yolculuk sonu taksimetre tutarı ve mali belge referansı kaydı
- Tahmini ücret ile nihai ücret ayrımı
- Resmi tarife değişikliklerinin yürürlük tarihleriyle yönetimi

## Faz 4 — Finans ve bayi
- TAG Cüzdan ledger
- Bayi paneli ve yükleme/mutabakat
- Hizmet bedeli ve KDV hesaplama
- Yetersiz bakiye kuralı ve aktif yolculuğu koruma
- Ödeme sağlayıcı adaptörleri (iş modeli kesinleşince)

## Faz 5 — Operasyonel özellikler
- Sürücü başvurusu, belge ve araç onayı
- Sohbet, arama ve otomatik çeviri
- Bildirim, kampanya ve davet sistemi
- Puanlama, destek, şikâyet ve admin raporları
- Türkçe/İngilizce/Arapça, RTL doğrulaması

## Faz 6 — Doğrulama ve yayın hazırlığı
- Birim, entegrasyon, uçtan uca ve güvenlik testleri
- Gerçek cihaz GPS/push/arka plan testleri
- Taksimetre/mali cihaz entegrasyon uygunluk testleri
- Yük, kesinti, yedek ve geri yükleme testleri
- Kapalı beta, pilot bölge, mağaza hazırlığı
- Canlıya geçiş için ayrı onay ve geri dönüş planı

## Yayın engelleri
- Pazarlık/karşı teklif özelliği geliştirilmez.
- Yetkili taksimetre/mali cihaz entegrasyonu ve hukuki uygunluk değerlendirilmeden nihai ücret taksimetre yerine uygulama tarafından hesaplanmış gibi sunulmaz.
- Mali model onayı olmadan cüzdan kesintisi canlıya açılmaz.
- Gerçek cihaz konum ve bildirim testleri geçmeden sürücü çağrı akışı canlıya açılmaz.
