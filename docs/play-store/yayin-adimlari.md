# Yayın adımları

## 0. Bir kerelik hazırlık

### Yükleme anahtarı (upload key)
Google Play App Signing kullanılır: Google uygulamayı kendi anahtarıyla imzalar, biz yalnızca
"yükleme anahtarı" ile imzalarız. Anahtar kaybolursa Play Console'dan sıfırlatılabilir.

Anahtarı henüz oluşturmadıysan (Android Studio ile gelen `keytool`):

```
keytool -genkeypair -v -keystore guardly-upload.jks -alias guardly -keyalg RSA -keysize 2048 -validity 10000
```

- `guardly-upload.jks` dosyasını **git'e koyma** (zaten `.gitignore`'da). Güvenli bir yere yedekle.
- `android/keystore.properties` dosyası oluştur (git'e girmez):

```
storeFile=C:/yol/guardly-upload.jks
storePassword=...
keyAlias=guardly
keyPassword=...
```

### Sunucu tarafı (bir kerelik, sonra her değişiklikte)
```
npm --prefix functions ci
firebase deploy --only functions,firestore:rules,storage
```
- `journeySentinel` (her dakika) ve `journeyRetention` (her gün) zamanlanmış işlevleri Blaze planı gerektirir.
- Vercel ortam değişkenleri: `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_WEB_API_KEY`, `FIREBASE_STORAGE_BUCKET`.
- Resend için doğrulanmış alan adın varsa: `firebase functions:config` yerine `.env` / parametre olarak `RESEND_FROM="Guardly <bildirim@alanadin.com>"`.

## 1. Her sürümde

1. `android/app/build.gradle` içinde `versionCode`'u artır (Play Console'daki son sürümden büyük olmalı; 1.1.0 = 12), `versionName`'i güncelle.
2. Kök klasörde `.env` dosyasında `VITE_API_BASE_URL` Vercel adresini göstermeli.
3. Derle:
   ```
   npm ci
   npm run build
   npx cap sync android
   cd android
   gradlew.bat bundleRelease
   ```
4. Çıktı: `android/app/build/outputs/bundle/release/app-release.aab`. Bunu Play Console'a yükle.

## 2. Play Console'da ilk kurulum

1. **Uygulama oluştur:** ad "Guardly", varsayılan dil Türkçe, uygulama, ücretsiz.
2. **Uygulama içeriği** bölümündeki her maddeyi doldur:
   - Gizlilik politikası: yukarıdaki adres.
   - Reklamlar: Hayır (uygulamada reklam yok).
   - Uygulama erişimi: inceleyiciler için bir test hesabı e-posta + şifre ver (giriş gerektiriyor).
   - İçerik derecelendirmesi: anketi doldur (şiddet/kumar yok; kullanıcılar arası konum paylaşımı var).
   - Hedef kitle: 18+ (ya da 13+; gizlilik politikası 13 yaş altını hariç tutuyor).
   - Veri güvenliği: [veri-guvenligi.md](veri-guvenligi.md).
   - Hesap silme: uygulama içinde Profil > "Hesabımı ve verilerimi sil"; web adresi delete-account sayfası.
   - Ön plan hizmeti izni beyanı ve konum izni: [izinler.md](izinler.md).
   - Sağlık / finans / haber: Hayır. Devlet uygulaması: Hayır.
3. **Mağaza girişi:** [magaza-metni.md](magaza-metni.md), simge (512x512), öne çıkan görsel (1024x500), en az 2 telefon ekran görüntüsü.

## 3. Test kanalları

- **Dahili test:** hemen yükle, kendi cihazlarında dene (inceleme beklemeden dakikalar içinde gelir).
- **Kapalı test (yeni kişisel hesaplar için zorunlu):** 2023 Kasım'dan sonra açılan *kişisel* geliştirici
  hesaplarında üretime çıkmadan önce **en az 12 test kullanıcısının 14 gün boyunca kesintisiz** kapalı
  teste katılmış olması gerekir. Kurumsal (şirket) hesaplarda bu şart yok.
  Test kullanıcılarını e-posta listesiyle ya da Google Grubu ile ekle, onlara katılım linkini gönder.
- 14 gün dolunca Play Console > Kontrol paneli > "Üretime erişim başvurusu" formunu doldur.

## 4. Cihazda mutlaka test edilecekler (yayın öncesi)

- Yolculuk başlat, ekranı kilitle, 20+ dakika bekle: izleyicinin haritasında konum güncelleniyor mu?
- Bildirim çubuğunda "Guardly seni koruyor" görünüyor mu, dokununca uygulama açılıyor mu?
- Ekran kilitliyken telefonu yumuşak bir zemine düşür: "Güvende misiniz?" alarmı geliyor mu?
- Kısa süreli (1 dk) yolculuk başlat, telefonu tamamen kapat: ~4 dk içinde izleyiciye "yanıt vermiyor" bildirimi geliyor mu?
- Uygulama kapalıyken süre dolunca hatırlatma bildirimi geliyor mu?
- Hesap silme: test hesabıyla sil, tekrar giriş yapılamadığını gör.
- Pil tasarrufu agresif cihazlarda (Xiaomi, Huawei, Samsung) Ayarlar > Pil > Guardly'yi "Kısıtlama yok" yapmak gerekebilir; bunu kullanıcıya uygulama içinde anlatmak sonraki iyileştirme olabilir.
