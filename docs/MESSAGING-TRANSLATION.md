# Mesajlaşma ve otomatik çeviri

- Sohbetler yolculuk bağlamına bağlanabilir; yalnızca konuşma katılımcıları mesaj gönderebilir.
- Mesajlar düz metindir, uzunluk sınırı vardır ve append-only saklanır.
- Kullanıcının tercih ettiği dil ve otomatik çeviri izni ayrı tutulur. Otomatik çeviri varsayılan olarak kapalıdır; kullanıcı etkinleştirir.
- Orijinal mesaj saklanır; çeviri ayrı kayıt olarak, hedef dil ve sağlayıcı kimliğiyle tutulur. Çeviri orijinal metnin üzerine yazılmaz.
- Dil aynıysa veya kullanıcı çeviriyi kapattıysa sağlayıcı çağrısı yapılmaz.
- Çeviri sağlayıcısı bir adaptör arayüzü arkasında tutulur; sağlayıcı anahtarı uygulama içine konulmaz.
- Üretimde mesaj gönderme/okuma endpoint'leri katılımcı yetkisini her istekte doğrulamalı, hız sınırlaması ve kötüye kullanım kontrolleri uygulamalıdır.

## Bu PR'ın sınırı
Domain mesaj/çeviri sözleşmesi, katılımcı kısıtlı DB şeması ve opt-in tercih alanı dahildir. Gerçek WebSocket/push dağıtımı, çeviri API sağlayıcısı, moderasyon/raporlama akışı ve medya ekleri henüz yoktur.
