# PostgreSQL canlı konum ve yakın taksi dağıtımı

- Sürücü çevrimiçi olma isteği, sürücü başvurusu ve seçilen ticari aracın onayını transaction içinde doğrular.
- Çevrimdışı olma, presence durumunu kapatır ve son canlı konum kaydını siler.
- Konum güncellemesi yalnızca çevrimiçi sürücü için kabul edilir; PostGIS geography(Point,4326) olarak yazılır ve kısa TTL ile saklanır.
- Süresi dolmuş konum kayıtları cleanup worker/cron ile silinmelidir.
- Yakın sürücü sorgusu PostGIS ST_DWithin ve ST_Distance kullanır; yalnızca onaylı sürücü, onaylı aktif araç, çevrimiçi durum, güncel konum ve pozitif tam sayı cüzdan bakiyesi olan sürücüleri döndürür.
- Bu sorgu çağrı kabulü değildir. Aynı çağrıya eşzamanlı sürücü kabulini tekilleştirmek için ayrı bir transaction/conditional update gerekir.

## Bu PR'ın sınırı
PostgreSQL presence/konum repository'si ve PostGIS yakın sürücü sorgusu dahildir. Gerçek authenticated API route'ları, WebSocket konum akışı, Redis presence cache, TTL worker ve mobil konum yayıncısı henüz yoktur.
