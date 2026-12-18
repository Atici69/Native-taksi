# TAG Taksi

Tek mobil uygulamada yolcu ve sürücü modlarını birleştiren, Türkiye'de resmi taksi tarifesi ve taksimetre esasına göre çalışan bağımsız taksi çağırma platformu.

**Pazarlık, teklif ve karşı teklif özelliği yoktur.** Yolculuk ücreti ilgili şehir ve araç sınıfı için geçerli resmi tarife ile yasal taksimetre üzerinden belirlenir. Uygulama öncesinde yalnızca tahmini ücret gösterebilir; nihai tutar taksimetrenin gösterdiği ücrettir.

> Bu proje Hero Taksi'den tamamen bağımsızdır. Hero Taksi deposuna, API'sine, veritabanına, sırlarına veya dağıtımına müdahale edilmez. Hero Taksi yalnızca özellik kapsamı için işlevsel referanstır; kodu ve altyapısı kopyalanmaz.

## Mimari belgeler
- [Sistem mimarisi](docs/ARCHITECTURE.md)
- [Ürün kapsamı ve özellikler](docs/PRODUCT-SCOPE.md)
- [Cüzdan, bayi ve hizmet bedeli](docs/WALLET-AND-FEES.md)
- [Uygulama yol haritası](docs/ROADMAP.md)

## Teknik yön
- Mobil: Flutter ile Android ve iOS için tek kod tabanlı, WebView olmayan uygulama.
- Sunucu: bağımsız API ve modüler monolit.
- Veri: PostgreSQL/PostGIS; Redis; özel dosya deposu.
- Canlı iletişim: WebSocket ve FCM/APNs push.
- Yönetim: ayrı web admin ve bayi panelleri.
- İlk diller: Türkçe, İngilizce, Arapça.

## Finans modeli
Sürücü bakiyesini yetkili bayi üzerinden önceden yükler. Konuşulan %10 hizmet bedeli ve yürürlükteki KDV, sürücünün TAG Cüzdanından tahsil edilecek şekilde tasarlanır. Bu platform hizmet bedeli, taksimetrenin gösterdiği yolcu ücretinden ayrıdır. Matrah ve tahsilat tetikleyicisi mali/hukuki onayla kesinleştirilir.

## Geliştirme disiplini
Özellikler çalışma dallarında geliştirilir, test edilir ve Pull Request üzerinden `main`e alınır. Canlı ortam ve dağıtım ayrı onay gerektirir. Hero Taksi ile ortak kod, veri tabanı, API veya secret kullanılmaz.
