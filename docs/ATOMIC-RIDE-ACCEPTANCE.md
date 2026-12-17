# Atomik sürücü çağrı kabulü

- Çağrı kabulü yalnızca authenticated driver actor için çalışmalıdır; actor kimliği request body'den alınmaz.
- Sürücü başvurusu onaylı, seçilen araç onaylı ve aktif, presence çevrimiçi olmalıdır.
- Cüzdan bakiyesi pozitif TRY kuruş olmalıdır. Bu kontrol yalnızca yeni çağrı kabulünde uygulanır; devam eden yolculuk cüzdan bakiyesi sıfıra inse de kesilmez.
- Sürücünün başka bir aktif yolculuğu varsa yeni çağrı kabul edilmez.
- Sürücü presence satırı kilitlenir; çağrı kaydı koşullu UPDATE ile yalnızca requested durumundayken atanır. Böylece aynı çağrı iki sürücüye atanamaz.
- Yolculuk satırı güncellemesi ve append-only ride_events kaydı tek transaction içindedir.
- Aynı idempotency anahtarıyla tekrar gelen istek aynı kabul sonucunu döndürür; farklı içerik reddedilir.

## Bu PR'ın sınırı
PostgreSQL transaction repository ve kabul use-case'i dahildir. Authenticated HTTP route, gerçek sürücü çağrı push bildirimi, timeout worker, driver response deadline ve gerçek DB concurrent load testleri henüz yoktur.
