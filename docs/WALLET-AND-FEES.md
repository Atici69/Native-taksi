# TAG Taksi — Cüzdan ve Hizmet Bedeli Politikası

## Belirlenen yön
- Sürücü TAG Cüzdan bakiyesini yetkili bayi üzerinden önceden yükler.
- Platform hizmet bedeli sürücünün TAG Cüzdan bakiyesinden tahsil edilir; yolcuya ödenen taksi yolculuk ücretiyle karıştırılmaz.
- Konuşulan oran %10 hizmet bedeli + yürürlükteki KDV'dir.
- Yükleme anında mı yoksa hizmet kullanımı/işlem sonrasında mı tahsil edileceği henüz kesinleşmemiştir. Sistem bu iki olasılığı destekleyecek şekilde kurgulanır; varsayılan davranış canlıya açılmaz.
- Yetersiz bakiye yeni yolculuk kabulünü engeller; aktif yolculuk kesilmez.

## Taksimetre ücretiyle ayrım
TAG Cüzdan kesintisi, taksimetrenin gösterdiği yolcu ücretini değiştirmez. Yolcu, ilgili resmi tarife ve yasal taksimetreye göre hesaplanan tutarı öder. Platformun sürücüden tahsil ettiği hizmet bedeli ayrı bir finansal işlemdir; yolculuk ücretine eklenmiş pazarlıklı bir fiyat değildir.

## Finansal uygulama ilkeleri
- Cüzdan hareketleri çift taraflı ledger kayıtlarıyla tutulur.
- Her yükleme/kesinti komutu benzersiz işlem kimliği ve idempotency anahtarı taşır.
- Bakiye kontrolü ve tahsilat atomik yapılır.
- İade ve düzeltme, geçmiş kaydı silmeden ters kayıtla yapılır.
- Hizmet bedeli ve KDV ayrı kalemler olarak, oran/matrah/yürürlük tarihiyle saklanır.
- Vergi oranı, matrah, belge düzeni ve tahsilat olayı mali müşavir/hukuk onayıyla yapılandırılır.

## Kesinleştirilecek sorular
1. %10 + KDV, sürücünün bayiye yaptığı her bakiye yüklemesinde mi kesilecek, yoksa cüzdan kullanımına bağlı bir hizmet bedeli mi olacak?
2. "Her işlem" yalnızca tamamlanan yolculukları mı kapsar, yoksa başka işlem türleri de var mı?
3. Bayi yüklemelerinde nakit/kart/transfer, onay ve mutabakat akışı nasıl olacak?
4. Minimum cüzdan bakiyesi hangi tutarda yeni çağrı kabulünü durduracak?

Bu konular kesinleşmeden finansal kesinti canlıya açılmaz.
