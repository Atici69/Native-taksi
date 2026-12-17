# TAG Taksi — Cüzdan ve Hizmet Bedeli Politikası

## Şu ana kadar belirlenen ticari yön
- Sürücü TAG Cüzdan bakiyesini yetkili bayi kanalıyla önceden yükler.
- Platform hizmet bedeli sürücünün bu bakiyesinden tahsil edilir; yolcuya ödenen yolculuk bedelinden doğrudan kesinti yapılması varsayılmaz.
- Kullanıcının belirttiği oran %10 hizmet bedeli + yürürlükteki KDV'dir.
- Bu bedel sürücü cüzdanı yüklemesi sırasında otomatik peşin kesinti olarak varsayılmayacaktır. Yükleme, cüzdana fon ekler; hizmet bedeli ayrı bir borç kaydı ve cüzdan tahsilatı olarak gösterilir.
- Yetersiz bakiye yeni yolculuk kabulünü engeller; aktif yolculuk kesilmez.

## Uygulama ilkesi
Hizmet bedeli hesaplama motoru yapılandırılabilir olacaktır. Oran, KDV kodu, matrah ve tahsilat tetikleyicisi yönetici tarafından yetki ve audit log ile sürümlenir. Kod içine sabit vergi oranı gömülmez.

## Henüz kesinleştirilmesi gerekenler
1. "Her işlem" hangi işlem türlerini kapsar: tamamlanan yolculuk, iptal, rezervasyon, ek hizmet veya başka işlem?
2. %10'un matrahı nedir: tarafların anlaştığı yolculuk tutarı mı, başka bir hizmet tutarı mı?
3. Kesinti hangi anda yapılır: yolculuk tamamlandığında mı, teklif kabulünde mi, başka bir aşamada mı?
4. Cüzdan bakiyesi hangi minimum eşikte yeni yolculuk kabulünü durdurur?
5. Bayi yüklemesinde nakit/kart/transfer, onay ve mutabakat akışı nasıl olur?

Bu sorular netleşmeden finansal kural canlı ortamda etkinleştirilmez. Her finansal hareket çift taraflı ledger kaydı, benzersiz işlem kimliği, idempotency ve ters kayıt desteğiyle tutulur.
