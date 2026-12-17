# TAG Taksi — Yolcu Hizmet Bedeli Modülü

## Amaç ve ürün kararı

Yolcudan, taksimetreyle belirlenen yolculuk ücretinden ayrı bir platform hizmet bedeli alınabilmesini sağlayan bağımsız ve yönetilebilir modül.

Başlangıç ticari parametresi:
- Hizmet bedeli: **20,00 TRY** (20 TL)
- KDV: yürürlükteki ve yönetici tarafından yapılandırılmış oran
- Yolcuya gösterilen ad: **Hizmet Bedeli**
- Para birimi: TRY; tüm tutarlar kuruş cinsinden tam sayı olarak saklanır.

Bu modül sürücüden alınan platform hizmet bedelinden (%10 + KDV) tamamen ayrıdır. Taksimetre tutarına eklenmez, taksimetre tutarını değiştirmez ve taksimetre hesabı yapmaz.

## Açma / kapatma

- Modül için bağımsız `enabled` ayarı bulunur.
- Modül ilk kurulumda **pasif** başlar. Yetkili yönetici açıkça etkinleştirir.
- Pasifken yeni yolculuklarda hizmet bedeli hesaplanmaz, gösterilmez ve tahsil edilmez.
- Aktifken geçerli yapılandırma ile hesaplanır ve yolculuk ücret dökümünde ayrı satır olur.
- Açma/kapatma ve parametre değişiklikleri rol kontrolü, gerekçe ve audit kaydı gerektirir.
- Bir ayar değişikliği başlamış veya tamamlanmış yolculukların fiyat snapshot'ını geriye dönük değiştiremez.

## Yönetim paneli ayarları

- Modül durumu: Aktif / Pasif
- Sabit hizmet bedeli (TRY)
- KDV oranı
- Geçerlilik başlangıç zamanı
- İsteğe bağlı kapsam: ülke/şehir veya hizmet türü; kapsam tanımlanmamışsa varsayılan olarak tüm yolculuklara sessizce uygulanmaz.
- Değişiklik geçmişi ve işlemi yapan yönetici

Tutar ve KDV oranı kod içine sabitlenmez. Başlangıç değeri 2.000 kuruş olarak sunulabilir; canlı tahsilat için yönetici etkinleştirmesi gerekir.

## Yolcu ve ödeme ekranları

- Taksimetre/yolculuk ücreti ayrı satırda gösterilir.
- TAG Taksi hizmet bedeli ayrı satırda gösterilir.
- Hizmet bedelinin KDV'si ve toplamı açıkça ayrıştırılabilir.
- Genel toplam, yalnızca tahsilat/ödeme ekranında kalemlerin toplamı olarak gösterilir; taksimetre ücreti alanı hiçbir zaman değiştirilmez.
- Nakit, kredi kartı ve TAG Cüzdan seçenekleri aynı fiyat dökümünü kullanır.
- Her ödeme yönteminde aynı yolculuk için hizmet bedeli yalnızca bir kez oluşturulabilir.
- Tahsilat kanalı/hesaplaşma yöntemi, ödeme sağlayıcısı ve nakit akışının teknik/mali tasarımı kesinleştirilmeden canlı tahsilat adaptörü etkinleştirilmez.

## Finansal kayıt ve güvenlik

- Ücret hesaplaması sunucuda yapılır; mobil istemcinin gönderdiği tutara güvenilmez.
- Hesaplama sonucu yolculuk bazında değiştirilemez fiyat snapshot'ı olarak saklanır: hizmet bedeli matrahı, KDV oranı, KDV tutarı, toplam, para birimi, yapılandırma sürümü ve zaman damgası.
- TRY tutarları kayan noktalı sayı yerine integer kuruş olarak saklanır.
- Tamamlama/ücretlendirme işlemi idempotent olmalıdır. Aynı event tekrar işlendiğinde ikinci ücret satırı veya ikinci tahsilat oluşmaz.
- Ledger hareketleri çift taraflı ve değiştirilemez kayıt prensibine uyar; düzeltme/iade ters kayıtla yapılır.
- Yetkisiz kullanıcılar ayarı değiştiremez; mobil uygulama içindeki görünürlük sunucu yetkilendirmesinin yerine geçmez.
- Modül kapatıldığında geçmiş kayıtlar korunur ve raporlanabilir.

## İptal, iade ve tahsilat sınırları

- Hizmet bedeli yalnızca tamamlanmış yolculuk için oluşturulur; iptal edilmiş yolculukta hizmet bedeli oluşturulmaz.
- Tamamlanmış yolculukta sonradan iade/itiraz olursa, iade ayrı ters kayıtla işlenir.
- Karttan doğrudan tahsilat, TAG Cüzdan bakiyesinden tahsilat veya nakit tahsilat/hesaplaşma yöntemleri için ayrı provider/settlement adapter sınırları kullanılır.
- Nakit yolculukta platform hizmet bedelinin kimin tarafından, hangi kanaldan ve ne zaman platforma aktarılacağı ayrıca kararlaştırılmadan otomatik tahsilat yapılmış gibi gösterilmez.
- Ödeme sağlayıcısı veya e-para kuruluşu entegrasyonu gerektiren işlemler yalnızca yetkili sağlayıcı API'leri üzerinden yürütülür. TAG Taksi kendisini lisanslı ödeme/e-para kuruluşu gibi konumlandırmaz.

## Test ve kabul ölçütleri

1. Modül pasifken yeni yolculukta hizmet bedeli sıfırdır; yolcu ekranında satır görünmez.
2. Modül aktif ve ayar 20,00 TRY olduğunda hizmet bedeli taksimetre satırından ayrı görünür.
3. KDV oranı değişince yalnızca yeni fiyat snapshot'ları yeni oranı kullanır.
4. Modül kapatılınca devam eden/tamamlanan eski yolculukların snapshot'ı değişmez.
5. Aynı yolculuk tamamlama olayı tekrar işlendiğinde ikinci hizmet bedeli oluşmaz.
6. İptal edilen yolculuk için hizmet bedeli oluşturulmaz.
7. Nakit, kart ve TAG Cüzdan ekranları aynı sunucu kaynaklı dökümü gösterir; tahsilat yöntemi ayrı adapter üzerinden izlenir.
8. Yönetici dışındaki roller ayarları okuyamaz/değiştiremez; tüm değişiklikler audit edilir.
9. Yuvarlama, sıfır/negatif tutar, geçersiz KDV oranı, eşzamanlı tekrar istekleri ve iade için birim/entegrasyon testleri bulunur.

## Açık entegrasyon işi

Bu belge modülün davranış sözleşmesidir. Uygulama; mevcut API, wallet ledger, ride completion, payment ve admin yetkilendirme katmanlarına bağlanırken ayrı PR içinde kodlanıp test edilmelidir. Nakit tahsilat/hesaplaşma ayrıntısı, sağlayıcı seçimi ve mali belge akışı varsayılmamalıdır.
