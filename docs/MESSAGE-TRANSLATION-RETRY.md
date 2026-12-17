# Mesaj otomatik çeviri tekrar kuyruğu

Mesajın orijinal metni daima saklanır ve tek doğru kaynak olarak kalır. Otomatik çeviri sağlayıcısı geçici hata verdiğinde kullanıcıya orijinal metin gösterilir; sistem başarısız çeviriyi hazır gibi işaretlemez.

## Worker

- Farklı kaynak/hedef dile sahip çeviri kayıtları `pending` olarak oluşturulur.
- Sağlayıcı anlık gönderim sırasında hata verirse kayıt `failed` durumuna geçer ve retry kuyruğunda kalır.
- Worker, `FOR UPDATE SKIP LOCKED` ile kayıtları toplu olarak alır ve beş dakikalık lease uygular.
- Dış sağlayıcı çağrıları transaction dışında yapılır.
- Başarılı sonuç yalnızca doğrulanmış metin ve sağlayıcı kimliğiyle `ready` durumuna yazılır.
- Hatalar 15 saniyeden başlayıp artan ve bir saatte sınırlanan bekleme süresiyle yeniden denenir.
- Her kayıt en fazla beş worker denemesi alır; sonrasında `failed` kalır.
- Sağlayıcı yapılandırılmamışsa worker çalışmaz; sahte çeviri gösterilmez.

Migration `0022_message_translation_retries.sql` retry sayacı, üst sınır, sonraki deneme zamanı ve kilit lease alanlarını ekler. Worker API sunucusunda sağlayıcı yapılandırıldığında üç saniyelik döngüyle çalışır.
