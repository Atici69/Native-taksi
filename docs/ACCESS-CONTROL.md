# Rol tabanlı yetkilendirme ve bayi kapsamı

## Roller
- passenger: yolculuk talebi oluşturma ve kendi yolculuklarını görme.
- driver: onaylı sürücü olarak çağrı kabul etme, konum yayınlama ve kendi cüzdanını görme.
- dealer: yalnızca atanmış sürücülere bakiye yükleme ve kendi raporlarını görme.
- support: destek süreçleri ve gerekli yolculuk görünürlüğü.
- operations: sürücü başvurusu inceleme ve operasyon görünürlüğü.
- finance: finansal defter ve mutabakat işlemleri.
- system_admin: sistem genelinde yönetim yetkisi.

## Yetkilendirme ilkeleri
- Mobil uygulamada buton gizlemek güvenlik kontrolü değildir; API her istekte rol ve kapsamı doğrular.
- Bayi, kendisine aktif atama yapılmamış sürücüye yükleme yapamaz.
- Finans, destek ve operasyon izinleri birbirinden ayrıdır.
- Kullanıcı kimliği olmadan yönetici rolü dahi yetki sağlamaz.
- Sürücü rolü, başvuru onayından ayrı olarak verilmiş olsa bile sürücü onayı ve aktif araç koşulları çağrı kabulünde tekrar kontrol edilir.

## Bu PR'ın sınırı
Domain izin matrisi, bayi-sürücü kapsam kontrolü ve rol/atama tabloları dahildir. Authenticated HTTP middleware, gerçek oturumdan actor çıkarımı, admin/dealer UI ve bayi yükleme servisleri henüz dahil değildir.
