# Resmi tarife ve ücret tahmini

TAG Taksi nihai yolculuk ücretini yazılımsal olarak hesaplayan veya taksimetre yerine geçen bir sistem değildir. Bu modül yalnızca resmi kaynaktan alınmış, yetkili kişi tarafından onaylanmış ve yürürlük tarihi tanımlanmış tarife parametreleriyle yolculuk öncesi tahmin üretir.

## Veri kuralları
- Her tarife şehir/bölge kodu, ticari taksi sınıfı, sürüm etiketi ve resmi karar/kaynak referansı taşır.
- Yürürlük başlangıcı ve varsa bitişi saklanır; tahmin zamanı yürürlük aralığında değilse hesap yapılmaz.
- Tutarlar TRY kuruş cinsinden tam sayı saklanır.
- Taslak tarife yayınlanmış kabul edilmez. Onaylayan kullanıcı ve onay zamanı tutulur.
- Tarife güncellemesi eski sürümü değiştirmek yerine yeni sürüm olarak kaydedilmelidir.

## Tahmin davranışı
- Sonuç `kind=estimate` ve `binding=false` alanlarını taşır.
- Mesafe/süre bileşenleri yaklaşık rota girdileridir; trafik, bekleme, resmi tarife ayrıntıları ve taksimetre ölçümü nedeniyle gerçek tutar farklı olabilir.
- Nihai ücret, yolculuk sonunda yetkili taksimetre/taksi mali cihazından doğrulanan kayıtla alınır. Elle girilen veya bu tahmin motorundan üretilen tutar nihai ücret olarak kullanılamaz.

## Önemli sınır
Bu PR'daki örnek test oranları gerçek bir şehir tarifesi değildir. Resmi tarife kaynağı ve gerçek yürürlük verileri ayrıca doğrulanıp yetkili onay süreciyle sisteme girilmeden canlıda gösterilmemelidir.
