# Veri güvenliği formu cevapları

Play Console > Uygulama içeriği > Veri güvenliği. Aşağıdaki cevaplar kodun mevcut haline göredir
(Aralık 2026). Uygulamaya yeni bir SDK (reklam, analitik, Crashlytics vb.) eklenirse güncellenmeli.

## Genel sorular

| Soru | Cevap |
|---|---|
| Uygulamanız gerekli kullanıcı veri türlerinden herhangi birini topluyor veya paylaşıyor mu? | **Evet** |
| Toplanan tüm kullanıcı verileri aktarım sırasında şifreleniyor mu? | **Evet** (HTTPS / TLS) |
| Kullanıcıların verilerinin silinmesini istemeleri için bir yol sunuyor musunuz? | **Evet**: uygulama içinde Profil > "Hesabımı ve verilerimi sil" ve web sayfası (delete-account) |

> "Paylaşma" Play'in tanımında üçüncü taraflara aktarım demektir. Kullanıcının **kendi seçtiği
> izleyicilere** konum göstermek, kullanıcının başlattığı bir aktarım olduğu için Play tanımına göre
> "paylaşma" sayılmaz. Firebase/Vercel gibi hizmet sağlayıcılar da "paylaşma" sayılmaz.
> Bu yüzden aşağıdaki türlerin hepsi **Toplanan: Evet, Paylaşılan: Hayır**.

## Veri türleri

| Kategori > Tür | Toplanıyor | Zorunlu mu | Geçici mi | Amaç |
|---|---|---|---|---|
| Konum > Kesin konum | Evet | Zorunlu (yolculuk özelliği için) | Hayır (30 gün saklanır) | Uygulama işlevselliği |
| Konum > Yaklaşık konum | Evet | Zorunlu | Hayır | Uygulama işlevselliği |
| Kişisel bilgiler > Ad | Evet | Zorunlu | Hayır | Uygulama işlevselliği, Hesap yönetimi |
| Kişisel bilgiler > E-posta adresi | Evet | Zorunlu | Hayır | Uygulama işlevselliği, Hesap yönetimi |
| Kişisel bilgiler > Kullanıcı kimlikleri | Evet | Zorunlu | Hayır | Uygulama işlevselliği, Hesap yönetimi |
| Kişisel bilgiler > Telefon numarası | Evet (kullanıcı eklerse) | İsteğe bağlı | Hayır | Uygulama işlevselliği |
| Ses > Ses kayıtları | Evet | İsteğe bağlı (yalnızca acil durumda) | Hayır (30 gün) | Uygulama işlevselliği |
| Uygulama bilgileri ve performansı | Hayır | | | |
| Cihaz veya diğer kimlikler | Evet (bildirim jetonu / FCM) | Zorunlu | Hayır | Uygulama işlevselliği |
| Uygulama etkinliği | Hayır | | | |
| Fotoğraflar / videolar | Hayır | | | |
| Kişiler (rehber) | Hayır | | | |
| Finansal bilgiler, sağlık, mesajlar, web geçmişi | Hayır | | | |

Notlar:
- Pil seviyesi yolculuk konumuyla birlikte izleyicilere gösterilir; Play'de ayrı bir veri türü değildir.
- Reklam veya analitik amacı **yok**; veriler satılmıyor.

## Güvenlik uygulamaları
- Veriler aktarım sırasında şifrelenir: Evet.
- Silme talebi: Evet (uygulama içi + web).
- Bağımsız güvenlik incelemesi: Hayır (isteğe bağlı).
