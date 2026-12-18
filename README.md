# Native-taksi

# TAG Taksi — Ana Geliştirme Programı

> Bu depo, **TAG Taksi** ürününün geliştirilmesi içindir. “Native-taksi” yalnızca GitHub depo adıdır. Hero Taksi ayrı bir projedir; bu depodaki çalışmalar Hero Taksi'nin koduna, altyapısına veya yayınına dokunmaz.

Geliştirme tek bir önceliklendirilmiş program üzerinden yürütülür. Aşamalar bağımlılıklarına göre sıralanır; gerekli işler paralel geliştirilebilir ancak kabul kapıları atlanmaz.

## Değişmez çalışma kuralları

- Yalnızca `Atici69/Native-taksi` deposunda çalışılır; Hero Taksi'ye müdahale edilmez.
- Hiçbir PR kullanıcı açıkça onaylamadan birleştirilmez.
- `main` dalına doğrudan commit/push yapılmaz; değişiklikler ayrı feature branch ve PR üzerinden sunulur.
- Kullanıcı onayı olmadan canlı yayın/deploy yapılmaz.
- Testi başarısız veya çalıştırılmamış iş tamamlandı sayılmaz; gerçek sağlayıcı/cihaz doğrulaması gereken işler ayrıca işaretlenir.
- Finansal işlemler idempotent, atomik, denetlenebilir ve mutabakata uygun tasarlanır.

## Öncelik sırasına göre ana program

1. **Mevcut durum ve PR envanteri:** Açık PR'ların diff, CI, bağımlılık, dal ayrışması, tekrar ve güvenlik incelemesi. Eski/geçersiz kılınmış PR'lar birleştirilmez.
2. **Entegrasyon omurgası:** API başlangıcı, yapılandırma, PostgreSQL/PostGIS bağlantısı, migration sırası, transaction/repository yapısı, health ve readiness kontrolleri.
3. **Kimlik ve erişim:** OTP/SMS, HMAC secret yönetimi, access/refresh token yenileme, oturum yönetimi, rol ve bayi kapsamı.
4. **Sürücü ve araç başvurusu:** Kayıt, belge yükleme ve güvenli saklama, yönetici incelemesi, sürücü/araç onayı.
5. **TAG Cüzdan ve bayi finansı:** Çift taraflı değiştirilemez muhasebe defteri, bayi tahsilatı ve bakiye yükleme, atomik bakiye işlemleri, idempotency, iade/ters kayıt, ekstre ve mutabakat.
6. **Yolculuk çekirdeği:** Çağrı oluşturma/dağıtma, atomik sürücü kabulü, yolculuk durum makinesi, varış, başlatma, bitirme, iptal ve denetim izi. Yalnızca gerekli onayları olan ve bakiyesi yeterli sürücü çağrı kabul edebilir.
7. **Mobil uygulama–API entegrasyonu:** Tek uygulamada yolcu/sürücü modları, kimlik, çağrı, teklif, aktif yolculuk, geçmiş ve cüzdan akışları.
8. **Harita ve GPS:** İzinli ön plan/arka plan konum, konum geçerlilik süresi, canlı takip, harita sağlayıcısı ve gerçek cihaz testleri.
9. **Taksimetre entegrasyonu:** Yetkili ve uyumlu cihaz/sağlayıcıdan doğrulanabilir ücret verisi. Uygulama taksimetreyi taklit etmez ve doğrulanmamış ücreti kesin ücret olarak kabul etmez.
10. **Ücretler ve tahsilat:** Taksimetre ücreti, sürücü hizmet bedeli ve yolcu hizmet bedeli ayrı tutulur. Sürücü hizmet bedeli iş kuralı **%10 + KDV**. Yolcu hizmet bedeli varsayılan **20 TL + KDV**, yönetim panelinden aç/kapat ve tutar/KDV yapılandırması. Hukuki uygunluk ve ödeme/mutabakat doğrulanmadan canlı tahsilat açılmaz.
11. **Bildirim ve mesajlaşma:** FCM/APNs token yönetimi, gönderim kuyruğu/tekrar denemeleri, mesajlaşma ve ihtiyaç halinde çeviri. Gerçek cihaz teslimatı ayrıca test edilir.
12. **Yönetim ve bayi panelleri:** Rol bazlı erişim; sürücü, araç, belge, bayi, finans, ücret ayarları, kampanya, destek, raporlama ve denetim kayıtları.
13. **Android ve iOS doğrulaması:** Platform derlemeleri, izinler, gerçek cihaz kurulumları ve yolcu-sürücü uçtan uca senaryoları.
14. **Son kabul ve yayın hazırlığı:** Güvenlik, gizlilik, performans, eşzamanlılık, finans mutabakatı, yedekleme/geri yükleme ve hata kurtarma testleri. Tüm PR'lar son kez incelenir; birleştirme ve yayın kararı kullanıcıya aittir.

## Ürün iş kuralları

- TAG Taksi, tek mobil uygulamada yolcu ve sürücü kullanımını destekleyecek şekilde geliştirilir.
- Ticari taksi yolculuğunda pazarlıklı/teklif usulü ücret belirlenmez; ücret, doğrulanmış taksimetre kaynağından alınır.
- Taksimetre ücreti, sürücü hizmet bedeli ve yolcu hizmet bedeli ayrı finansal kalemlerdir.
- Sürücü hizmet bedeli: **%10 + KDV**; kesinti matrahı, zamanı ve sözleşmesel dayanağı doğrulanmadan otomatik tahsilat devreye alınmaz.
- Yolcu hizmet bedeli: başlangıç değeri **20 TL + KDV**; varsayılan kapalı olmalı, tutar ve KDV oranı yetkili yönetici tarafından değiştirilebilmelidir. Tahsilat, hukuki ve teknik kabul tamamlanmadan etkinleştirilmez.
- Sürücü cüzdanı bayi üzerinden yüklenir; bakiye yetersizliği yeni yolculuk kabulünü engeller. Finans hareketleri denetlenebilir ve mutabakat yapılabilir olmalıdır.

## İlerleme takibi

Her aşama için ayrı ayrı şu bilgiler kaydedilir: kapsam, ilgili PR/issue, bağımlılıklar, test komutları ve sonuçları, açık riskler, gerçek dünya doğrulama gereksinimleri ve kabul durumu. “CI başarılı” tek başına gerçek SMS, ödeme, Firebase, GPS veya taksimetre entegrasyonunun sahada doğrulandığı anlamına gelmez.

**Canlı ana kontrol listesi:** [TAG Taksi — Ana geliştirme programı ve tamamlanma kontrol listesi (#62)](https://github.com/Atici69/Native-taksi/issues/62)
