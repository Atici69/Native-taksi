# TAG Taksi

TAG Taksi; tek Flutter uygulamasında yolcu ve sürücü modlarını, gerçek API entegrasyonunu, doğrulanmış taksimetre ücret kanıtını ve denetlenebilir finansal kayıtları bir araya getiren bağımsız bir ulaşım platformudur.

> Bu depo yalnızca TAG Taksi içindir. Hero Taksi ve diğer projelerden bağımsız tutulur.

## Ana proje hedefi

Ürünü fikir/prototip aşamasından; güvenli, test edilmiş, gerçek sağlayıcılarla doğrulanmış ve son kullanıcı kabulüne hazır bir sisteme taşımak.

## Değişmez çalışma kuralları

1. Yalnızca `Atici69/Native-taksi` deposunda çalışılır. Hero Taksi deposuna, API'sine, veritabanına veya yayınına dokunulmaz.
2. `main` dalına doğrudan commit/push yapılmaz. Her geliştirme ayrı bir feature/docs branch üzerinde yürütülür.
3. Pull request'ler açık ve taslak tutulur. Kullanıcının açık onayı olmadan merge yapılmaz.
4. Kullanıcının açık onayı olmadan canlıya deploy/yayın yapılmaz.
5. Gerçek para hareketi, gerçek tahsilat/iade veya finansal sağlayıcı üzerinde işlem başlatılmaz.
6. Her değişiklik uygun testlerle doğrulanır. Çalıştırılmayan test başarılı kabul edilmez; başarısız test çözülmeden iş tamamlandı sayılmaz.
7. Kodun yazılmış olması tek başına tamamlanma kanıtı değildir. CI, entegrasyon, gerçek sağlayıcı/cihaz doğrulaması ve kabul testleri ayrı ayrı kaydedilir.
8. Finansal işlemler idempotent, atomik, çift taraflı kayıtlı, denetlenebilir ve mutabakat yapılabilir olmalıdır.
9. Taksimetre ücreti yalnızca yetkili/uyumlu kaynaktan alınan doğrulanmış kanıta dayanır. Uygulama taksimetreyi taklit etmez ve nihai taksimetre ücretini kendisi hesaplamaz.
10. Harici servis, cihaz, API anahtarı, hesap yetkisi veya hukuki/finansal karar gerektiğinde ilgili iş açıkça bloke edilir; sahte entegrasyonla tamamlanmış gösterilmez.

## Ana yol haritası ve tamamlanma kapıları

Aşamalar bağımlılık sırasına göre yürütülür. Bir aşamanın kabul ölçütleri sağlanmadan sonraki aşama tamamlandı ilan edilmez.

### 1. Mevcut durum ve PR/branch denetimi
- Açık PR'ların tamamının envanterini çıkar: başlık, kaynak/hedef branch, değişen dosyalar, commit, CI, test kapsamı ve risk.
- Branch ayrışması, yinelenen işler, superseded PR'lar ve bağımlılık zincirlerini belirle.
- Her PR için merge-base ve güncel hedef branch uyumunu değerlendir.
- Başarısız/eksik CI kontrollerini ve güvenlik risklerini kaydet.
- Çıktı: önceliklendirilmiş PR karar tablosu ve tek güvenilir geliştirme sırası.

### 2. API ve veri altyapısı
- API başlangıcı, konfigürasyon ve secret doğrulaması.
- PostgreSQL/PostGIS bağlantısı, migration sırası ve migration idempotence.
- Repository/transaction sınırları, hata yönetimi, loglama ve health/readiness uçları.
- Temiz veritabanında kurulum, yedekleme ve geri yükleme senaryoları.

### 3. Kimlik, oturum ve erişim
- Yolcu/sürücü kayıt ve giriş akışları.
- OTP, SMS sağlayıcı bağlantısı, HMAC secret yönetimi.
- Access/refresh token yenileme ve oturum iptali.
- Rol, bayi kapsamı ve sunucu tarafı yetkilendirme testleri.
- Gerçek SMS gönderimi ayrıca doğrulanır.

### 4. Sürücü ve araç onboarding
- Sürücü başvurusu ve belge yükleme.
- Özel belgelerin güvenli saklanması ve erişim sınırları.
- Yönetici incelemesi, onay/red ve denetim izi.
- Sadece onaylı sürücü ve araçların çağrı kabul edebilmesi.

### 5. Yolculuk, dispatch ve durum makinesi
- Yolcu çağrısı, uygun sürücü arama ve teklif iletimi.
- Atomik sürücü kabulü; aynı çağrının iki sürücüye atanmasını engelleme.
- Başlatma, devam, tamamlama, iptal ve hata durumları.
- Idempotency, audit/event kayıtları ve yarış koşulu testleri.
- Yeni çağrı kabulü için onaylı/online sürücü, geçerli konum ve gerekli bakiye koşulları.

### 6. Harita, GPS ve mobil API entegrasyonu
- Yolcu ve sürücü ekranlarının gerçek API ile bağlanması.
- Konum izinleri, foreground/background GPS, TTL/lease ve canlı takip.
- Harita sağlayıcısı, rota/konum doğruluğu ve pil tüketimi.
- Gerçek Android/iOS cihazlarında izin ve arka plan testleri.

### 7. Yetkili taksimetre entegrasyonu
- Uygun ve yetkili taksimetre/mali cihaz sağlayıcısının seçimi.
- Cihaz kaydı, sürücü/araç eşleştirmesi ve cihaz onay akışı.
- İmzalı, zaman damgalı ve doğrulanabilir ücret kanıtı.
- Sefer tamamlamanın doğrulanmış kanıta bağlanması.
- Sağlayıcı entegrasyonu yoksa sistem fail-closed kalır; kontrol atlatılmaz.

### 8. Finans, cüzdan ve tahsilat
- Sürücü/bayi cüzdanları ve değiştirilemez çift taraflı ledger.
- Atomik debit/credit, idempotency anahtarları, ters kayıt/iade.
- Sürücü hizmet bedeli, KDV ve yolcu hizmet bedelini ayrı tutma.
- Ekstre, raporlama ve mutabakat.
- Sürücü hizmet bedeli için mevcut ürün kuralı: %10 + KDV; matrah ve tahsilat tetikleyicisi doğrulanmadan otomatik kesinti yapılmaz.
- Yolcu hizmet bedeli yapılandırılabilir olmalı; hukuki/teknik uygunluk doğrulanmadan canlı tahsilat açılmaz.
- Bakiye yetersizliği ve başarısız tahsilat senaryoları test edilir.

### 9. Bildirim ve mesajlaşma
- SMS, FCM ve iOS APNs bağlantıları.
- Cihaz token yaşam döngüsü, outbox, retry ve teslimat kayıtları.
- Yolcu/sürücü mesajlaşması ve gerekiyorsa çeviri servisleri.
- Gerçek cihazda push teslimatı doğrulanır.

### 10. Yönetim ve bayi panelleri
- Rol bazlı yönetici ve bayi erişimi.
- Sürücü, araç, belge, yolculuk ve kullanıcı yönetimi.
- Cüzdan, tahsilat, komisyon, ücret ayarları ve mutabakat raporları.
- Kampanya, destek/şikâyet, audit ve operasyon raporları.

### 11. Mobil uygulama, güvenlik ve son kabul
- Tek Flutter uygulamasında yolcu/sürücü modlarının tamamlanması.
- Android debug/release ve iOS simulator/cihaz doğrulaması.
- Güvenlik, KVKK, gizlilik, sözleşmeler ve veri saklama kontrolleri.
- Performans/yük, eşzamanlılık, yedekleme ve geri kazanım testleri.
- Yolcu ve sürücü için uçtan uca gerçek senaryolar.
- Açık hata, risk, dış bağımlılık ve test sonuçlarını içeren son kabul dosyası.

## İş durumu tanımları

| Durum | Anlamı |
|---|---|
| Yapılmadı | Geliştirme başlamadı |
| Geliştiriliyor | Kod üzerinde çalışma sürüyor |
| Test bekliyor | Kod hazır, test/CI doğrulaması eksik |
| Test başarısız | Testte hata bulundu; tamamlanmadı |
| CI başarılı | İlgili otomatik kontroller geçti |
| Entegrasyon doğrulandı | Bağımlı bileşenlerle birlikte çalıştığı doğrulandı |
| Gerçek ortam doğrulandı | Gerçek sağlayıcı/cihaz üzerinde test edildi |
| Son onay bekliyor | Teknik kabul tamamlandı; kullanıcı kararı gerekli |

Her PR açıklamasında kapsam, bağımlılıklar, test komutları/sonuçları, CI bağlantısı ve gerçek dünya doğrulama sınırları belirtilir.

## 19 Aralık 2026 başlangıç durum kaydı

Bu bölüm anlık fotoğraftır; her denetimde tarih ve kanıtlarla güncellenmelidir.

- Depoda daha önce 61 açık PR olduğu kaydedilmişti. Güncel sayı ve tüm PR durumları Aşama 1 envanterinde yeniden doğrulanacaktır.
- `main` son doğrulanan commit: `6dfaca2172161ba8afb50f5658ad849b4d27355a`.
- PR #65 (`fix/driver-service-fee-typecheck`) açık taslak; API typecheck/build/test ve PostgreSQL/PostGIS migration kontrolleri başarılı olarak raporlanmıştı. PR, `feature/driver-service-fee-settlement` tabanına dayanır; taban branch'in CI durumu ayrıca ele alınmalıdır.
- PR #64 (`fix/remove-orphan-dispatch-test`) açık taslak; head commit için CI sonucu bu kayıt sırasında doğrulanmamıştı.
- PR #63 (`docs/tag-taksi-master-roadmap`) açık taslak; README'ye önceki ana yol haritası ve kuralları eklemeyi amaçlar.
- PR #56, önceki incelemede #57 tarafından superseded olarak işaretlenmişti; güncel diff/branch doğrulaması yapılmadan merge adayı sayılmaz.
- FCM, APNs, SMS ve çeviri ile ilgili PR'larda CI başarısı gerçek servis veya cihaz teslimatını kanıtlamaz.
- Gerçek taksimetre sağlayıcısı ve doğrulanmış üretim kanıtı kritik dış bağımlılıktır. Sağlayıcı doğrulanana kadar sefer tamamlamanın fail-closed davranışı korunur.
- Önceki incelemede korumalı branch ayarları etkin görünmüyordu. Bu durum doğrudan `main` yazma izni olarak yorumlanmaz.

## Çalışma ve raporlama ritmi

1. Her oturumda önce bu README ve ana takip issue'si okunur; en son commit/PR/CI durumu yeniden doğrulanır.
2. En yüksek öncelikli, bağımlılıkları hazır iş seçilir.
3. Ayrı branch üzerinde küçük, incelemeye uygun değişiklik yapılır.
4. İlgili testler çalıştırılır; sonuçlar PR açıklamasına ve takip kaydına yazılır.
5. Başarısız veya çalıştırılamayan testler açıkça raporlanır.
6. Her iş sonunda tamamlananlar, kalanlar, blokajlar ve sıradaki tek iş bildirilir.
7. Oturum dışında kesintisiz çalışma varsayılmaz. Zamanlanmış/arka plan yürütme ayrıca kurulup doğrulanmadıkça yalnızca aktif çalışma oturumlarında ilerleme kaydedilir.

## Son teslim ölçütü

TAG Taksi ancak tüm kritik akışlar gerçek entegrasyonlarla doğrulandığında, test ve güvenlik kapıları geçtiğinde, finansal kayıtlar mutabık olduğunda ve açık riskler raporlandığında teknik olarak kabul aşamasına gelir. Son merge, canlı yayın ve ticari kullanıma geçiş kararı kullanıcıya aittir.

## Takip kayıtları

- Ana geliştirme ve kabul kontrol listesi: [Issue #62](https://github.com/Atici69/Native-taksi/issues/62)
- Açık PR'lar: [Pull requests](https://github.com/Atici69/Native-taksi/pulls)
- Otomatik testler: [GitHub Actions](https://github.com/Atici69/Native-taksi/actions)

## Denetim günlüğü — 19 Aralık 2026 (ilk tarama)

- İlk tam açık PR listesinde 65 kayıt görüldü; iki test düzeltme PR'ı daha açıldıktan sonra açık PR sayısı 67'ye çıktı.
- PR #66 bu ana planın README değişikliğidir. PR #63 de README üzerinde önceki bir yol haritası değişikliği içerir; iki dokümantasyon PR'ı aynı dosyaya dokunduğu için #66 güncel ve kapsamlı plan adayıdır. #63 henüz kapatılmadı veya birleştirilmedi.
- PR #1 API CI typecheck hatası: `apps/api/src/dispatch/postgres-dispatch-offers.test.ts`, aynı dalda bulunmayan `./postgres-ride-acceptance.js` modülünü içe aktarıyor. PR #64 bu yetim test kopyasını main'den kaldırmayı öneriyor; ilgili dispatch implementasyonu ve test PR #23'te bulunuyor. PR #64 için CI henüz doğrulanmış değil.
- PR #20 API CI hatası: `authorization.test.ts` içinde `exactOptionalPropertyTypes` açıkken `resourceOwnerId: undefined` verilmesi. Düzeltme PR #67'de ayrı branch ile sunuldu; CI çalışması başlatıldı.
- PR #17 Mobile CI hatası: Türkçe `Taksi çağır` ve İngilizce `Request a taxi` metinleri kart başlığı ve butonda ikişer kez görünüyor; testler tek eşleşme bekliyordu. Beklentiyi mevcut UI davranışıyla uyumlu hale getiren PR #68 açıldı; CI çalışması başlatıldı.
- İncelenen diğer CI örneklerinde PR #21, #22, #27, #47 ve #65 için başarılı sonuçlar; PR #1, #17 ve #20 için başarısız sonuçlar görüldü. Bu liste tüm PR'ların nihai CI envanteri değildir; her head commit için ayrı kontrol sürdürülecek.
- PR #19 için taranan commit bazlı pull_request workflow listesinde sonuç bulunmadı; bu, testlerin geçtiği anlamına gelmez.
- PR #67 ve #68 açık taslaktır; henüz CI tamamlanmadığı için düzeltmeler doğrulanmış sayılmaz.

### PR bağımlılık ağacı bulgusu — 19 Aralık 2026

- Açık PR listesinde 67 kayıt var; 50 farklı hedef branch kullanılıyor. Yalnızca dört PR doğrudan `main` hedefli: #1, #63, #64 ve #66.
- PR'ların çoğu zincir halinde birbirlerinin branch'lerini hedefliyor. Bu nedenle PR'ları numara sırasına göre değil, bağımlılık ağacının kökünden başlayarak değerlendirmek gerekiyor.
- Açık PR listesinde hedef olarak kullanılan ancak kendisi açık bir PR head branch'i olmayan iki dal görüldü: `feature/driver-service-fee-settlement` ve `feature/mobile-api-client`. Bu dalların mevcut/merge edilmiş/eski durumları ayrıca doğrulanmalı; bunlara dayanan PR'lar otomatik olarak birleştirilebilir sayılmaz.
- PR #67 düzeltmesi için API CI tamamlandı ve başarılı: typecheck, build ve tests geçti. PR açık taslak durumunda.
- PR #68'in ilk CI çalışması, sürücü kartının görünür alanda olmaması nedeniyle başarısız oldu. Teste liste kaydırma adımı eklendi; ikinci CI çalışması devam ediyor. Sonuç gelmeden başarılı sayılmayacak.

### Devam eden denetim kaydı — 19 Aralık 2026, 15:25 (TR)

- README ana planı `docs/tag-taksi-master-plan-2026-12-19` dalında tutuluyor; bu değişiklik PR #66 üzerinden incelenmek üzere açık/taslak kalır. `main` değiştirilmedi.
- PR #66, 11 aşamalı ana tamamlama planını, kabul ölçütlerini, proje izolasyonunu, finansal güvenlik ilkelerini ve önceki denetim bulgularını içeriyor.
- PR #63 de README yol haritası değişikliği içerdiği için #66 ile dokümantasyon çakışması riski vardır. İki PR da kullanıcı onayı olmadan birleştirilmeyecek; #66 kapsamlı güncel plan adayı olarak korunacaktır.
- Güncel açık PR aramasında #68 (mobil test beklentisi düzeltmesi), #67 (API test girdisi düzeltmesi), #66 (ana plan dokümantasyonu), #65 (sürücü hizmet bedeli/meter fail-closed testi), #64 (yetim dispatch testinin kaldırılması) ve #63 (önceki roadmap) görünmektedir.
- README'de kayıtlı son doğrulamaya göre PR #67'nin API CI'si başarılıdır. PR #68 için ilk CI başarısız olmuş ve test kaydırma adımıyla yeni deneme başlatılmıştır; yeni denemenin sonucu bu güncellemede bağımsız olarak doğrulanmadığından PR #68 başarılı kabul edilmemiştir.
- PR #65'in başarılı API CI sonucu, kendi head commit'i için geçerlidir; taban branch'in ve tüm bağımlılık zincirinin doğrulandığı anlamına gelmez.
- PR #64 head CI'si için doğrulanmış sonuç henüz kayıtlı değildir.
- Bir sonraki teknik öncelik: açık PR'ların tamamında head/base/merge-base/CI/test kapsamı envanterini tamamlamak; ardından kök bağımlılık PR'larından başlayarak başarısız CI'ları düzeltmek. Gerçek taksimetre sağlayıcısı, gerçek SMS ve FCM/APNs cihaz teslimatı harici doğrulama blokajları olarak kalır.
- Bu kayıtta merge, deploy, gerçek tahsilat veya finansal işlem yapılmamıştır.

### CI hata incelemesi — PR #68 — 19 Aralık 2026

- PR #68 head commit `fa33facc17a20bdfa16c07d1efbbf10e0d7cdd15` için Mobile CI run #581 başarısızdı.
- Hata uygulama kodunda değil, widget test sıralamasındaydı: test sürücü moduna geçtikten sonra listeyi kaydırıyor, ardından ekranın üst kısmından kaybolmuş olan `Sürücü modu` başlığını arıyordu.
- Düzeltme `fix/mobile-gps-widget-test-expectations` dalına commit edildi: `4576dda8b7c337ce576d6666ec86e5f5b27c4053`. Test artık sürücü başlığını kaydırmadan önce doğruluyor, sonra aşağıdaki sürücü kartı metinlerini kontrol etmek için listeyi kaydırıyor.
- Yeni commit için Actions sonucu henüz görünmedi; CI beklemede/doğrulanmadı. Bu nedenle PR #68 tamamlandı sayılmaz.
- PR #68'in tabanı PR #17'nin `feature/mobile-gps` dalıdır. PR #17'nin kendi Mobile CI'si de başarısız olduğundan #68'in yeşil olması tek başına bu bağımlılık zincirini tamamlamaz.

### API CI kök nedenleri — PR #1 / #20 — 19 Aralık 2026

- PR #20 head `9244390c6054f12bd962d69a56a2b4588b72f5a4`, API CI run #93'te typecheck aşamasında başarısız oldu. Hata: `authorization.test.ts` içinde `resourceOwnerId: undefined` alanı `exactOptionalPropertyTypes` ile uyumsuz.
- PR #67 aynı test girdisini düzelten child PR'dır; head `be972616d67b5d17bee60f7bcd758ffe82c0c7ab` için API CI başarılı (typecheck/build/tests). PR #20'nin kendisi hâlâ başarısız head commit taşır; #67'nin başarılı olması #20'yi otomatik olarak yeşile çevirmez. Merge yapılmadı.
- PR #1 head `23acf586740f5ede9fe2e148003a63ec5531dcbd`, API CI run #543'te typecheck aşamasında başarısız oldu. Hata: `apps/api/src/dispatch/postgres-dispatch-offers.test.ts` dosyası aynı branch'te bulunmayan `./postgres-ride-acceptance.js` modülünü import ediyor.
- PR #64 bu yetim test dosyasını `main`den kaldırıyor. Patch incelendi; testlerin PR #23'te gerekli implementasyonla birlikte korunduğu PR açıklamasında belirtiliyor. PR #64 head için CI run bulunmadığından düzeltme henüz doğrulanmış değil.
- Öncelik kararı: #67 başarılı test düzeltmesi olarak korunur; #64 CI doğrulaması beklenir; #20 ve #1 bağımlılıkları çözülmeden merge adayı sayılmaz.

### Son kontrol — 19 Aralık 2026, 15:25 sonrası

- PR #68 düzeltme commit'i `4576dda8b7c337ce576d6666ec86e5f5b27c4053` için Mobile CI run #582 başladı. Son kontrol anında Flutter kurulumu sürüyordu; test sonucu henüz yok.
- PR #68 GitHub metadata'sında mergeable=true ve draft=true görünüyordu; bu yalnızca PR'ın teknik mergeability sinyalidir, CI başarısı veya kabul anlamına gelmez.
- PR #66 README güncellemesinin son head commit'i `3b77844d75c7fd950c74dfaaf576d25356fb4fba`. GitHub metadata'sında mergeable=false ve draft=true görünüyor; neden netleşmeden merge adayı kabul edilmeyecek. main değişmedi.
- Bu oturumda doğrulanan yeni teknik bulgular ve CI durumları Issue #62'ye de kaydedilmiştir.

### Mobil bağımlılık zinciri ve son test düzeltmesi — 19 Aralık 2026

- PR #17'nin Mobile CI run #145 başarısızlığı incelendi. `flutter analyze` başarılı; widget testlerinde `Taksi çağır` ve `Request a taxi` metinleri kart başlığı ve buton eyleminde iki kez bulunduğu için testlerin `findsOneWidget` beklentisi yanlıştı. PR #68 bu beklentileri `findsNWidgets(2)` olarak düzeltiyor.
- PR #68'in önceki run #582 başarısızlığı, `Çevrim dışı` sürücü durum kartı metninin testte liste kaydırıldıktan sonra aranmasından kaynaklandı. Son commit `3b5e7508ffc8fbdbc5381828b65e84e8a7d24f43` ile bu kontrol kaydırma öncesine taşındı.
- Son commit için Mobile CI run #583'te statik analiz ve birim/widget testleri başarılı tamamlandı. Android debug APK derlemesi sürüyor; artifact yükleme henüz başlamadı. Dolayısıyla tüm workflow tamamlanmış veya PR #68 CI başarılı kabul edilmedi.
- PR #68, PR #17'nin `feature/mobile-gps` dalını taban alıyor. PR #17'nin kendi run #145'inde aynı test beklentisi hataları vardı. PR #68 düzeltmeleri kendi branch'inde doğrulanıyor; PR #17'nin kendi head'ine aktarım/bağımlılık çözümü ayrıca planlanmalıdır.
- PR #64'ün silmeyi önerdiği `postgres-dispatch-offers.test.ts` test dosyası PR #23'ün `feature/protected-api-routes` dalında aynı test kapsamıyla, gerekli `PostgresRideDispatchRepository` implementasyonuyla birlikte bulunduğu doğrulandı. Ancak PR #64 head commit'i `08a9705eb2ef8ad23f4794fb1d8ec631ebb252c5` için workflow run listesi boş ve commit status kontrolü de boş döndü; PR #64 hâlâ CI doğrulaması bekliyor.
- PR #64, PR #1'in main tabanlı yetim-test hatasını hedefler. Silme işlemi tek başına dispatch işlevinin doğrulandığı anlamına gelmez; PR #23'ün implementasyon ve test zinciri de kendi CI/bağımlılıklarıyla doğrulanmalıdır.
- Bu güncellemede `main`e commit, PR merge, canlı deploy veya finansal işlem yapılmadı.


### Mobil CI kabul kapısı — PR #68 — 19 Aralık 2026

- Mobile CI run #583 (run ID `50487381405`), PR #68 head `3b5e7508ffc8fbdbc5381828b65e84e8a7d24f43` için tamamen başarılı tamamlandı.
- Başarılı adımlar: Flutter kurulumu, Android/iOS native host proje üretimi, konum izin tanımları, bağımlılık kurulumu, statik analiz, unit/widget testleri, Android debug APK derlemesi ve artifact yüklemesi.
- GitHub Actions artifact: `tag-taksi-debug-apk`, 78,173,438 byte; 2 Ocak 2027'ye kadar saklanıyor. Artifact, run #583 üzerinden indirilebilir.
- Bu sonuç PR #68'in kendi head commit'ine ve PR #17'nin o anki base commit'i `ab6cf035fae26091144ad191fa8d3ce1172becf7` ile oluşan CI merge ref'ine aittir. Böylece mobil GPS tabanı + test düzeltmesi birlikte CI'da doğrulanmıştır; gerçek Android/iOS cihaz testi, release imzası ve mağaza yayını doğrulanmış değildir.
- PR #68 açık/taslak kalır. Merge ve canlı yayın yapılmadı.
- Sıradaki mobil iş: GPS ve API entegrasyonunun cihaz üzerinde gerçek izin/konum/arka plan davranışı ile doğrulanması; daha sonra release yapılandırması ve iOS simulator/cihaz kapısı.


### API zinciri doğrulaması ve branch ayrışması — 19 Aralık 2026

- PR #23 (`feature/protected-api-routes`) için son API CI run #605 (`50362613118`) başarılıdır: typecheck, build ve testler geçti. PR head `80d4bd1f97328da1dc29abd45df10c55b8a11c51`, başarılı run'ın commit'i `00162dfb0182986f98a224438c09dacf165cdca9` üzerine yalnızca `docs/PROTECTED-API-DISPATCH.md` dosyasında 5 ekleme/1 silme yapan tek commit ileridedir. Bu nedenle API kodu için başarılı test kanıtı vardır; güncel head'deki fark dokümantasyon değişikliğidir.
- PR #27 (`feature/driver-onboarding-api`) için API CI run #610 (`50362754050`) başarılıdır: typecheck, build, testler, PostgreSQL/PostGIS migration uygulaması ve migration idempotence kontrolü geçti. Son head `9763f783da3279149365b5354497b219ff118c8d` bu run ile eşleşir.
- PR #27'nin kod CI'si yeşil olsa da branch ilişkisi temiz değildir: hedefi PR #26'nın `feature/ride-messaging-translation` dalıdır; karşılaştırmada PR #27 42 commit önde, hedef dal 8 commit geride ve ortak tabandan sonra 5 dosyada aynı anda değişiklik vardır: `0017_user_notifications_inbox.sql`, `postgres-meter-evidence-repository.test.ts`, `protected-routes.test.ts`, `analysis_options.yaml`, `widget_test.dart`. PR #27 metadata'sı mergeable=false gösteriyor. Bu yüzden CI başarısı, branch çatışmalarının çözüldüğü anlamına gelmez.
- PR #23 de hedefi `feature/wallet-account-provisioning` (PR #22'nin head dalı) olacak şekilde 53 commit önde; hedef dal ortak tabandan 14 commit ileride ve dört dosyada ortak değişiklik var: `postgres-driver-review-repository.test.ts`, `analysis_options.yaml`, `ride_test.dart`, `widget_test.dart`. PR #23 metadata'sı mergeable=false gösteriyor. CI'nin başarılı olması bu branch ayrışmasını çözmez.
- PR #23 ve #27'nin testleri başarılı olsa da iki büyük API dalı güncel tabanlarına doğrudan birleştirilmeye hazır değil. Bir sonraki entegrasyon işi, bu dört/beş ortak dosyada değişiklikleri karşılaştırıp ayrı bir entegrasyon dalında kontrollü biçimde çözmek ve yeniden CI çalıştırmaktır. Hiçbir branch force-push/rebase veya PR merge yapılmadı.
- PR #64 için hâlâ workflow run yok ve commit status listesi boş; bu PR mergeable=true görünse de CI doğrulaması bulunmuyor. Testin PR #23'te korunduğu doğrulandı; PR #64'ü test kanıtı olmadan tamamlanmış sayma.
- PR #66 ana plan PR'ı şu anda GitHub metadata'sında mergeable=true ve açık/taslak durumundadır. Yalnızca README değiştirir; merge edilmedi.


### Açık PR envanteri ve entegrasyon riski — 19 Aralık 2026

- Güncel GitHub açık PR envanteri yeniden çekildi: 67 açık PR, tamamı taslak.
- İlk metadata taramasında 11 PR için `mergeable=false` göründü: #66, #48, #42, #29, #28, #27, #26, #24, #23, #20 ve #19. Bu sinyal tek başına kesin çatışma kanıtı değildir; karşılaştırma ve ortak taban dosyalarıyla birlikte değerlendirilir.
- Branch karşılaştırmasında büyük ayrışmalar:
  - #20: 5 commit önde / 39 geride; eski atomik kabul uygulaması olarak açıklamasında zaten superseded işaretli.
  - #19: 44 önde / 1 geride.
  - #23: 53 önde / 14 geride; 4 ortak dosyada değişiklik.
  - #24: 17 önde / 22 geride.
  - #26: 19 önde / 10 geride.
  - #27: 42 önde / 8 geride; 5 ortak dosyada değişiklik.
  - #28: 31 önde / 26 geride.
  - #29: 29 önde / 20 geride.
  - #42: 16 önde / 3 geride.
  - #48: 13 önde / 19 geride.
- #18, #11–#15 gibi bazı PR'larda compare sonucu diverged olsa da GitHub metadata mergeable=true döndü; bu nedenle yalnızca ahead/behind sayısına bakarak çatışma kararı verilmez. Dosya düzeyinde çakışma ve GitHub mergeability birlikte değerlendirilir.
- #66'nın main ile compare sonucu 11 commit ahead / 0 behind ve yalnızca README değişikliği; PR metadata mergeability sinyali farklı zamanlarda true/false döndüğü için tekrar kontrol edilmeden kesin çatışma denmeyecek. #63 aynı README dosyasında eski/örtüşen alternatif dokümantasyon PR'ı olarak açık kalıyor.
- Entegrasyon sırası: superseded #20 ayrı tutulur; önce düşük bağımlılıklı kök branch'ler ve temel API/finans doğrulaması, sonra #22→#23 ve #25→#26→#27→#28→#29 gibi zincirler dosya çakışmaları çözülerek ilerletilir. Büyük branch'lere otomatik force-push/rebase yapılmaz.
- Bu envanter yalnızca açık PR metadata ve Git karşılaştırmasıdır; 67 PR'ın tüm kodları satır satır güvenlik incelemesinden geçmiş sayılmaz.
