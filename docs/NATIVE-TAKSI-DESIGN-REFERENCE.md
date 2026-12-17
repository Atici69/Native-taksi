# Native Taksi — Mobil Uygulama Tasarım Referansı

Durum: **Görsel yön onaylandı; uygulamaya henüz uygulanmadı.**

Bu belge, 17 Aralık 2026 tarihinde oluşturulan iki ekranlı Native Taksi konsept görselini temel alan tasarım yönünü kaydeder. Konsept görsel, bu belgenin oluşturulduğu ChatGPT konuşmasında kullanıcı tarafından onaylanmıştır. Görselin kendisi henüz bu depoya ikili dosya olarak eklenmemiştir; uygulama geliştirme sırasında `docs/design/native-taksi-booking-ride-reference.png` konumuna eklenmelidir.

## Onaylanan görsel yön

- Modern, güven veren, sade ve profesyonel yerel taksi uygulaması.
- Açık/beyaz ağırlıklı yüzeyler; sarı taksi vurguları ve kontrollü koyu metinler.
- Harita, yolculuk akışının ana görsel alanı olmalı.
- Yuvarlatılmış bilgi panelleri, net tipografi, kolay dokunulabilir büyük eylem butonları.
- Gereksiz süsleme ve yoğun görsel kalabalıktan kaçınılmalı.
- Tek Flutter uygulamasında yolcu ve sürücü modları arasında tutarlı tasarım dili kullanılmalı.

## Konseptteki ekranlar

### 1. Yolcu — taksi çağrısı / sürücü geliyor
- Üst alanda Native Taksi logosu ve bildirim erişimi.
- Harita üzerinde yolcunun konumu, sürücünün aracı ve tahmini yaklaşma bilgisi.
- Alt bilgi panelinde çağrı durumu, mesafe/süre ve tahmini varış bilgisi.
- Çağrı iptali gibi eylemler belirgin olmalı.
- Tahmini ücret, yalnızca bilgilendirme amaçlı gösterilmeli; pazarlıklı ücret veya kesin taksimetre ücreti gibi sunulmamalı.

### 2. Yolcu — devam eden yolculuk
- Sürücü adı, araç ve plaka bilgisi; doğrulanmışsa puan bilgisi.
- Harita üzerinde gerçek rota ve konum güncellemeleri.
- Yolculuk durum adımları açıkça gösterilmeli.
- Ücret alanı, onaylı taksimetre/cihaz entegrasyonundan gelen gerçek tutarı göstermeli.
- Yolculuğu bitirme eylemi yalnızca yetkili ve doğrulanmış yolculuk akışına bağlı olmalı; uygulama tek başına taksimetreyi taklit etmemeli.

## Uygulama kuralları

1. Bu belge görsel yönü tanımlar; konsept görseli çalışan uygulama veya tamamlanmış ekran olarak kabul edilmez.
2. Tasarım, gerçek API ve gerçek yolculuk durumlarıyla bağlanmadan tamamlanmış sayılmaz.
3. Harita, sürücü konumu, ETA, plaka, puan ve ücret gibi bilgiler örnek/sahte verilerle canlıymış gibi gösterilmemeli.
4. Türkiye'de ticari taksi yolculuk bedeli geçerli resmi tarife ve uygun taksimetre/cihaz verisine dayanmalı. Yolcu ile sürücü arasında pazarlıklı ücret akışı eklenmemeli.
5. Öncelik sırası: işlevsel akış, erişilebilirlik, güvenilirlik ve cihaz testleri; görsel son rötuşlar en son.
6. Android ve iOS ekran boyutları, sistem güvenli alanları, yazı ölçeklendirme ve Türkçe/İngilizce/Arapça (RTL) metin uzunlukları test edilmeli.

## Gerçek uygulamaya dönüştürme kapsamı

- Flutter içinde gerçek yolcu çağrı ve yolculuk ekranlarını oluştur.
- Ekran durumlarını backend yolculuk durumlarıyla eşleştir.
- Harita ve canlı konum sağlayıcısını yapılandır; bağlantı/izin yokken açık hata ve boş durum göster.
- Sürücü/araç verilerini API'den getir.
- Tahmini varış ve varsa tahmini tutarı açıkça tahmin olarak etiketle.
- Taksimetre tutarını yalnızca doğrulanmış cihaz/entegrasyon verisinden al.
- Widget, API sözleşmesi ve gerçek cihaz testleri ekle.

## Kabul ölçütleri

- Ekranlar yalnızca görsel maket değil, gerçek uygulama içindeki Flutter ekranlarıdır.
- Yolcu çağrı oluşturabilir; uygun sürücü çağrıyı alıp kabul edebilir.
- Harita ve yolculuk durumları backend ile tutarlıdır.
- Ağ kesintisi, konum izni reddi ve boş sürücü sonucu düzgün yönetilir.
- Örnek ücret veya örnek konum gerçek veri gibi gösterilmez.
- Android ve iOS için temel yolculuk akışı cihazlarda doğrulanır.
