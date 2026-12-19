# Kimlik ve sürücü başvurusu — geliştirme sözleşmesi

Bu PR, kimlik ve sürücü başvurusu alanının ilk sunucu tarafı domain katmanını hazırlar.

## Dahil olanlar
- E.164 telefon ve desteklenen dil (tr/en/ar) doğrulama şemaları.
- Sürücü başvurusu gönderiminde temel profil, araç ve özel dosya referansı doğrulaması.
- Başvuru durum makinesi: draft → submitted → under_review → approved/rejected; askıya alma ve yeniden inceleme geçişleri.
- Sürücü modunun ve çağrı kabul yetkisinin yalnızca onaylı başvuruda açılmasını ifade eden domain kontrolleri.
- Belge dosyasının kendisini değil, özel nesne deposundaki anahtarını, SHA-256 özetini ve inceleme durumunu saklayan PostgreSQL migration.
- Başvuru durum geçmişi için ayrı audit tablosu.

## Güvenlik sınırları
- Mobil istemcinin rol seçmesi sürücü yetkisi vermez. Nihai yetki kontrolü API tarafında ve her korumalı işlemde yapılmalıdır.
- documentReferences yalnızca sunucunun ürettiği, oturum sahibine bağlı ve özel depoya ait referanslar olmalıdır. Bu PR tek başına upload yetkilendirmesi sağlamaz.
- Dosyalar public bucket/URL üzerinden sunulmamalıdır.
- Telefon doğrulama OTP sağlayıcısı, oturum/token üretimi, hız sınırlama, cihaz/oturum iptali ve kimlik doğrulamalı HTTP route'ları bu PR'da henüz yoktur.
- Mevcut temel şemadaki parola alanı, OTP/şifresiz giriş kararı verilmeden canlı kimlik doğrulama için kullanılmamalıdır.

## Test
- Telefon ve dil doğrulaması.
- Araç ve belge referansı alanlarının doğrulanması.
- Sürücü başvuru durum geçişleri.
- Onay öncesi sürücü modu ve çağrı kabulünün engellenmesi.

## Bilinçli olarak kapsam dışı
Gerçek OTP sağlayıcı bağlantısı, kimlik/ehliyet dosya yükleme uçları, yönetici inceleme API'si, access/refresh token yönetimi ve gerçek veritabanı entegrasyon testleri. Bunlar güvenli sağlayıcı ve deployment kararlarıyla ayrı PR'larda tamamlanacaktır.
