# Kampanyalar ve davet sistemi

- Operations/system_admin kampanya taslağı oluşturur, ayrı onaylar ve ayrı yayımlar. Yayındaki kampanya duraklatılabilir.
- Kampanyalar tüm kullanıcılara, yalnızca yolculara veya yalnızca sürücülere hedeflenebilir.
- Kullanıcı yalnızca aktif ve kendi rolüne uygun kampanyaları görür; aynı kampanyaya tekrar katılma isteği aynı claim kaydını döndürür.
- Her kullanıcı için tek referral code üretilir. Davet edilen hesap kodu kullanır; kendini davet etme ve aynı invitee için birden fazla davet engellenir.
- Operations referral attribution kaydını `qualified` veya `rejected` olarak inceleyebilir.

## Finansal sınır
Bu PR kampanya ve referral kayıtlarını yönetir; otomatik nakit/TRY cüzdan ödülü, indirim tahsilatı veya referral komisyonu dağıtmaz. Ödül tutarı, uygunluk koşulu, muhasebe karşı hesabı ve vergi uygulaması kesinleşmeden finansal ledger kaydı oluşturulmaz.
