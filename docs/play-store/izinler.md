# İzin gerekçeleri (Play Console beyanları için)

Guardly **ACCESS_BACKGROUND_LOCATION istemez.** Ekran kapalıyken takip, kullanıcının yolculuğu
başlatmasıyla açılan ve kalıcı bildirim gösteren bir ön plan hizmetiyle yapılır. Bu yüzden
"arka planda konum" beyanı ve videosu gerekmez; yalnızca **ön plan hizmeti** beyanı gerekir.

## Ön plan hizmeti beyanı (FOREGROUND_SERVICE_LOCATION)

Play Console > Uygulama içeriği > Ön plan hizmeti izinleri.

- **Hizmet türü:** Konum (location)
- **Kullanıcıya görünen özellik:** Yolculuk koruması
- **Açıklama (TR):**
  > Kullanıcı bir yolculuk başlattığında Guardly, yolculuk bitene kadar konumunu kullanıcının
  > seçtiği güvenilir kişilerle canlı paylaşır, düşme algılar ve yolculuk süresi dolduğunda
  > kullanıcıyı kontrol eder. Telefon cebe konduğunda ve ekran kilitlendiğinde de bu korumanın
  > kesintisiz sürmesi gerekir; aksi halde acil durumda konum iletilemez. Hizmet yalnızca
  > kullanıcı yolculuğu başlattığında açılır, bildirim çubuğunda sürekli görünür ve kullanıcı
  > yolculuğu bitirdiğinde kapanır.
- **Açıklama (EN):**
  > When the user starts a journey, Guardly shares their live location with trusted contacts
  > they chose, detects falls and checks in when the journey timer runs out. This must keep
  > working while the phone is in a pocket with the screen locked, otherwise the location cannot
  > be delivered in an emergency. The service only starts when the user starts a journey, shows a
  > persistent notification the whole time and stops when the user ends the journey.
- **Video:** Play bir video linki isteyebilir (YouTube "liste dışı" yeterli). 30 sn'lik ekran kaydı:
  yolculuğu başlat → bildirim çubuğunda "Guardly seni koruyor" görünür → ekranı kilitle →
  başka telefonda izleyici haritasında konumun güncellendiğini göster → yolculuğu bitir, bildirim kaybolur.

## İzin listesi

| İzin | Neden | Ne zaman istenir |
|---|---|---|
| ACCESS_FINE_LOCATION / COARSE | Yolculuk sırasında canlı konumu izleyicilere iletmek | Yolculuk başlatılırken |
| FOREGROUND_SERVICE, FOREGROUND_SERVICE_LOCATION | Ekran kapalıyken konum ve düşme algılamanın sürmesi | Otomatik (çalışma zamanı izni değil) |
| WAKE_LOCK | Yolculuk boyunca zamanlayıcıların durmaması | Otomatik |
| RECORD_AUDIO | Acil durum tetiklendiğinde 10 saniyelik ses kaydı (kanıt), yalnızca izleyicilerle paylaşılır | Yolculuk başlatılırken |
| POST_NOTIFICATIONS | Acil durum bildirimleri, hatırlatmalar, kalıcı koruma bildirimi | Giriş sonrası / yolculuk başlatılırken |
| SCHEDULE_EXACT_ALARM | Süre dolumu ve "İyi misin?" hatırlatmalarının zamanında gelmesi (izin verilmezse yaklaşık zamanda gelir) | İstenmez; kullanıcı ayarlardan açabilir |
| VIBRATE | Alarm ve kontrol titreşimi | Otomatik |
| RECEIVE_BOOT_COMPLETED | Yeniden başlatma sonrası zamanlanmış hatırlatmaların korunması | Otomatik |
| INTERNET, ACCESS_NETWORK_STATE | Sunucu bağlantısı | Otomatik |

Kaldırılan izinler: `CAMERA` (kullanılmıyordu), `USE_EXACT_ALARM` (Play'de yalnızca alarm/takvim
uygulamalarına izinli), `USE_FULL_SCREEN_INTENT` (Play'de yalnızca arama/alarm uygulamalarına izinli).
