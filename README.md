# TAG Taksi

Tek mobil uygulamada yolcu ve sürücü modlarını birleştiren, InDrive tarzı teklif/karşı teklif akışına sahip bağımsız ulaşım platformu.

> Bu proje Hero Taksi'den tamamen bağımsızdır. Hero Taksi deposuna, API'sine, veritabanına, sırlarına veya dağıtımına müdahale edilmez. Hero Taksi yalnızca özellik kapsamı için işlevsel referanstır; kodu ve altyapısı kopyalanmaz.

## Mimari belgeler

- [Sistem mimarisi](docs/ARCHITECTURE.md)
- [Ürün kapsamı ve özellikler](docs/PRODUCT-SCOPE.md)
- [Cüzdan, bayi ve hizmet bedeli](docs/WALLET-AND-FEES.md)
- [Uygulama yol haritası](docs/ROADMAP.md)

## Teknik yön

- Mobil: Flutter ile Android ve iOS için tek kod tabanlı, WebView olmayan native-rendered uygulama.
- Sunucu: bağımsız API ve modüler monolit.
- Veri: PostgreSQL/PostGIS; Redis; özel dosya deposu.
- Canlı iletişim: WebSocket ve FCM/APNs push.
- Yönetim: ayrı web admin ve bayi panelleri.
- İlk diller: Türkçe, İngilizce, Arapça.

## Finans modeli — karar özeti

Sürücü bakiyesini yetkili bayi üzerinden önceden yükler. Belirlenen hizmet bedeli (%10) ve yürürlükteki KDV, sürücünün TAG Cüzdan bakiyesinden tahsil edilir; yolcuya ödenen yolculuk bedelinden doğrudan kesinti varsayılmaz. Matrah ve tahsilat tetikleyicisi mali/hukuki onayla kesinleştirilir ve sistemde yapılandırılabilir tutulur.

## Geliştirme disiplini

Özellikler çalışma dallarında geliştirilir, test edilir ve Pull Request üzerinden `main`e alınır. Canlı ortam ve dağıtım ayrı onay gerektirir. Hero Taksi ile ortak kod, veri tabanı, API veya secret kullanılmaz.
