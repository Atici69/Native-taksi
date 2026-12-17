# Bayi üzerinden sürücü cüzdanına bakiye yükleme

- Bayi kimliği doğrulanmış oturumdan alınır; istemcinin gönderdiği dealer ID tek başına güvenilir değildir.
- Bayi yalnızca kendisine aktif olarak atanmış sürücüye yükleme yapabilir.
- Alıcı sürücünün başvurusu ve ticari aracı onaylı olmalıdır.
- Tutar TRY kuruş cinsinden pozitif tam sayıdır.
- Bayi kullanılabilir bakiyesi, aynı transaction içinde kilitlenerek kontrol edilmelidir.
- Aynı idempotency anahtarıyla yinelenen aynı komut ikinci kez deftere yazılmaz; farklı payload ile anahtar tekrar kullanımı reddedilir.
- Yükleme, dealer clearing hesabından driver available hesabına dengeli çift taraflı journal olarak kaydedilir.
- Bu işlem yolculuk ücretini veya sürücünün yolcudan aldığı taksimetre tutarını değiştirmez.

## Bu PR'ın sınırı
Top-up use-case, dealer authorization, assignment/driver approval checks ve repository transaction sözleşmesi dahildir. Gerçek PostgreSQL repository, bayi fonlama/ödeme entegrasyonu, finans onayı ve yönetim ekranı henüz yoktur. %10 + KDV hizmet bedeli bu yükleme akışına otomatik eklenmemiştir.
