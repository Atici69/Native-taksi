# TAG Taksi — Ürün Kapsamı ve Özellik Eşitliği

## Ürün tanımı
TAG Taksi, tek mobil uygulamada hem yolcu hem sürücü olarak kullanılabilen, teklif/karşı teklif temelli bağımsız yolculuk pazaryeridir. Native mobil istemci, bağımsız API, web yönetim paneli ve bayi operasyonlarından oluşur.

## Yolcu özellikleri
- Kayıt, giriş, telefon/e-posta doğrulama ve profil
- Haritada mevcut konum, alım ve varış noktası seçimi
- Yolculuk talebi oluşturma ve fiyat teklifi verme
- Sürücü tekliflerini/karşı tekliflerini görme, kabul/ret
- Sürücü ve araç bilgileri, yaklaşan sürücüyü canlı izleme
- Anlık yolculuk ve ileri tarihli rezervasyon
- Yolculuk geçmişi, makbuz/işlem bilgisi
- Sürücüyle uygulama içi mesajlaşma ve arama akışı
- Puanlama, şikâyet, destek ve güvenlik bildirimi
- Kampanya, davet ve bildirimler
- Türkçe, İngilizce, Arapça

## Sürücü özellikleri
- Aynı hesapta sürücü rolüne başvuru/aktif etme
- Kimlik, ehliyet, araç ve gerekli belgeleri güvenli yükleme
- Yönetici/bayi inceleme ve onay süreci
- Çevrimiçi/çevrimdışı durumu
- Konum paylaşımı ve uygun yolculuk taleplerini alma
- Teklif verme, karşı teklif ve yolculuğu kabul etme
- Yolculuk başlatma, sürdürme, tamamlama ve iptal akışı
- Rezervasyonlar, geçmiş ve kazanç/işlem dökümü
- TAG Cüzdan bakiyesi, bayi yüklemesi ve ledger geçmişi
- Mesajlaşma, otomatik çeviri, puanlama, kampanya ve destek

## Tek uygulamada rol deneyimi
- Bir hesapta iki rol desteklenir; yolcu ve sürücü profilleri ayrı alanlarda tutulur.
- Sürücü modu, sürücü başvurusu onaylanmadan etkinleşmez.
- Rol değişimi mevcut aktif yolculukla çakışamaz; aktif yolculuk varsa kullanıcıya güvenli akış gösterilir.
- Push bildirimi ve deep link doğru role ve yolculuğa yönlendirir.

## Yönetici ve bayi
- Yönetici: kullanıcı, sürücü başvurusu, belge, araç, yolculuk, teklif, ödeme, cüzdan, kampanya, destek ve rapor yönetimi.
- Finans: bayi yüklemeleri, ledger, hizmet bedeli/KDV dökümü, iade ve mutabakat.
- Bayi: yetkili olduğu sürücülere bakiye yükleme talebi/işlemi; kendi işlemleri ve raporları.
- Tüm ayrıcalıklı eylemler denetim kaydına yazılır.

## Özellik tamamlama ilkesi
Hero Taksi işlevsel kapsamı referans alınarak bir özellik matrisi hazırlanır. Her özellik TAG Taksi için yeniden tasarlanır, bağımsız uygulanır ve test edilir. Hero Taksi kaynak kodu, veri tabanı, API, sır veya dağıtım yapılandırması kopyalanmaz. Eksik veya farklı davranışlar açıkça işaretlenir; "tam özellik eşitliği" test kanıtı olmadan ilan edilmez.
