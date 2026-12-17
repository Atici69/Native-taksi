# Sürücü konumu ve gizlilik

- Sürücü canlı konumu yalnızca sürücü çevrimiçiyken ve açık konum paylaşım izni varken alınır.
- Enlem/boylam aralığı, konum doğruluğu ve zaman damgası sunucuda doğrulanır.
- Gelecek zamanlı, eskimiş veya düşük doğruluklu konumlar çağrı dağıtımında kullanılmaz.
- Yolcuya sürücü konumu yalnızca sürücü ve araç onaylı, sürücü çevrimiçi ve konum güncelken gösterilir.
- İlk veri modeli yalnızca sürücünün son konumunu tutar; sürekli geçmiş rota izi oluşturmaz.
- Konum kaydı `expires_at` ile kısa ömürlü tasarlanmıştır. Üretimde süreli silme işi ve çevrimdışı olduğunda konumun silinmesi/erişimin kesilmesi zorunludur.
- Konum verisi loglara, hata mesajlarına veya analitik olaylara gereksiz şekilde yazılmamalıdır.

## Bu PR'ın sınırı
Konum güncellemesi doğrulama domain'i, sürücü çevrimiçi durumu ve PostGIS son-konum tablosu dahildir. Gerçek GPS izinleri, Android/iOS arka plan konum servisi, WebSocket/Redis akışı, TTL temizleme worker'ı ve harita sağlayıcısı entegrasyonu henüz yoktur.
