# Sürücü ve araç yönetici incelemesi

- Sürücü başvurusu yalnızca `under_review` durumundayken karara bağlanır.
- Onay için tüm zorunlu belgeler onaylanmış ve ticari araç onayı tamamlanmış olmalıdır.
- Ret kararı gerekçe gerektirir; karar veren yönetici/operasyon kullanıcısı ve zaman damgası audit geçmişine yazılır.
- Finans ve destek rolleri sürücü belgesi inceleyemez; yalnızca operasyon veya sistem yöneticisi bu yetkiye sahiptir.
- Araç `is_active=true` olabilmek için `approval_status=approved` koşulunu sağlamalıdır.
- Sürücü başvuru onayı, her çağrı kabulünde sunucu tarafında yeniden doğrulanır.

## Bu PR'ın sınırı
Domain karar akışı, araç onay alanları ve inceleme audit tablosu dahildir. Yönetici web arayüzü, dosya görüntüleme için imzalı URL, OCR/antifraud taraması ve gerçek API endpoint'leri sonraki adımlardır.
