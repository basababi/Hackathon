# Дэлгүүрт өгөх заавар

Багийн хөгжүүлэгчид зориулав. Данс нээсний дараа дээрээс доош дагана.

| Файл | Юунд |
| --- | --- |
| `listing.md` | Нэр, тайлбар, түлхүүр үг (монгол, англи) |
| `play-icon-512.png` | Google Play-ийн дүрс. App Store-ын дүрс төслийн дотор бий |
| `play-feature-1024x500.png` | Google Play-ийн толгой зураг |
| `screenshots/play/` | Google Play-ийн дэлгэцийн зураг, 1080 × 1920 |

App Store-ын дэлгэцийн зургийг (6.9 инч) доорх iOS ажил гаргаж өгнө.

## 1. Нийтлэхээс өмнө шийдэх

- [ ] **Аппын ID** `mn.hursurh.app`. Анх илгээсний дараа солигдохгүй. Солих бол `capacitor.config.json`, `android/app/build.gradle`, `MainActivity.java`-гийн багц, `strings.xml`, Xcode төсөл, `.github/workflows/app.yml` дотор хамт солино.
- [ ] **Холбоо барих и-мэйл.** Хоёр дэлгүүр хоёулаа нийтэд харуулна. `src/contact.js`-ийн `contactEmail`-д бичнэ. Ингэхэд «Асуудал мэдээлэх» товч, нууцлалын бодлогын хаяг хоёулаа гарна.
- [ ] **Сервер.** Вэбээ эхэлж байршуулж, [README.md](../README.md)-ийн «Сервер ба бүртгэл» хэсгийн хувьсагчдыг тохируулна. Дараа нь вэб хаягаа `APP_API_URL`-аар өгч build хийнэ. Өгөөгүй бол аппад нэвтрэх, багийн хэсэг **байхгүй** болно.
- [ ] **Нэвтрэх кодын захидал.** Gmail, Yahoo зэрэг өөр өөр хаяг руу код илгээж, спам руу ороогүйг шалгана.

## 2. Хувилбар ба build

Хувилбар бүрт дугаарыг өсгөнө: `android/app/build.gradle` дотор `versionCode`, `versionName`, Xcode-д Build, Version.

```sh
npm ci
npm test
APP_API_URL=https://таны-хаяг npm run build:app
```

Дэлгүүр шинэ хувилбарыг нийтэлсний **дараа** Vercel дэх `ANDROID_LATEST` эсвэл `IOS_LATEST`-д дугаарыг нь бичиж, дахин deploy хийнэ. Хуучин хувилбартай утсанд мэдэгдэл гарна. Хоёр дэлгүүр өөр өдөр батлах тул тусад нь өөрчилнө. App Store-ын анхны хувилбар гарсны дараа `IOS_STORE_URL`-ийг бичнэ.

PowerShell дээр: `$env:APP_API_URL='https://таны-хаяг'; npm run build:app`

### Android

1. Гарын үсгийн түлхүүрийг **нэг удаа** үүсгэнэ. Файл, нууц үгийг git-д оруулахгүй, хоёр газар хадгална.
   ```sh
   keytool -genkeypair -v -keystore hursurh-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
   ```
2. Төслийн үндсэн хавтаст `keystore.properties` үүсгэнэ. git үүнийг алгасна.
   ```properties
   storeFile=C:/зам/hursurh-upload.jks
   storePassword=…
   keyAlias=upload
   keyPassword=…
   ```
3. `cd android` хийгээд `./gradlew bundleRelease`. Гарах файл: `android/app/build/outputs/bundle/release/app-release.aab`.

### iOS

Mac-гүйгээр build хийж болно. `main`, `app-release` салбарт код илгээх бүрд `.github/workflows/app.yml` ажиллана.

1. GitHub-ийн **Actions → Phone app** хэсэгт `ios` ажил ногоон болсныг шалгана. Ажил аппыг iPhone симуляторт суулгаж, `tests/app-tour.js`-ээр бүх гол дэлгэцээр явж, жишээ карт 3, 2, 4 гэж уншигдсаныг шалгана.
2. Ажлын хуудасны доод талаас `ios-pictures`-ийг татна. App Store-д тавих найман зураг дотор нь байна.
3. Apple данстай болсны дараа гарын үсгийн түлхүүрүүдээ GitHub Secrets-д хийж, TestFlight руу илгээх алхам нэмнэ.

`android` ажил мөн адил эмулятор дээр явж, зургаа `android-pictures`-д, туршилтын APK-г `hursurh-debug-apk`-д үлдээнэ. Зураг, файлыг татахад GitHub-д нэвтэрсэн байх хэрэгтэй.

Repo хувийн бол macOS-ийн минут төлбөртэй байж болно.

## 3. Асуулгын хариулт

### Google Play: Data safety

Google-ийн тодорхойлолтоор утаснаас гарсан мэдээллийг л «цуглуулсан» гэж үзнэ. `APP_API_URL`-тай build-д:

| Асуулт | Хариулт |
| --- | --- |
| Мэдээлэл цуглуулдаг уу? | Тийм. Нэвтэрсэн хэрэглэгчээс л |
| Personal info | Name (сонголттой), Email address, User IDs |
| Location | Approximate location (дүүрэг, хороо, сонголттой), Precise location (админы хяналтын цэгийн координат) |
| App activity | Other user-generated content (өрхийн тэмдэглэл, цэгийн нэр, тестийн дүн, сануулга) |
| Заавал уу? | Үгүй. Апп бүртгэлгүй ажиллана |
| Зорилго | App functionality. И-мэйлд мөн Account management |
| Бусадтай хуваалцдаг уу? | Үгүй. Vercel, Upstash, Brevo нь багийн өмнөөс ажилладаг үйлчилгээ үзүүлэгч |
| Дамжуулахдаа шифрлэдэг үү? | Тийм |
| Бүртгэл үүсгэх арга | Username and other authentication (и-мэйл, нэг удаагийн код) |
| Бүртгэл устгах холбоос | `https://таны-хаяг/privacy.html#delete` |

Google апп доторх устгалтаас гадна вэб холбоосыг [заавал шаарддаг](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en). `APP_API_URL`-гүй build-д эхний асуултад **Үгүй** гэж хариулна.

### Apple: App Privacy

Email Address, Name, User ID, Coarse Location, Precise Location, Other User Content → App Functionality. Хэрэглэгчтэй холбоотой, хянахад ашиглахгүй. `ios/App/App/PrivacyInfo.xcprivacy` үүнтэй таарна. `APP_API_URL`-гүй build илгээвэл **Data Not Collected** гэж хариулж, файлын `NSPrivacyCollectedDataTypes`-ийг хоосолно.

Бүртгэл үүсгэдэг апп дотроосоо устгах боломжтой байхыг Apple [5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/)-д шаарддаг. Энэ нь «Миний бүртгэл → Бүртгэлээ устгах» хэсэгт бий.

### Бусад

| Асуулт | Хариулт |
| --- | --- |
| Хуудасны хэл | Google Play: монгол (mn-MN), англи. App Store-д монгол хэл [байхгүй](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations). Монголын дэлгүүр English (U.K.) хувилбарыг харуулдаг тул монгол бичвэрийг тэнд, англи бичвэрийг English (U.S.)-д тавина |
| Нууцлалын бодлогын холбоос | `https://таны-хаяг/privacy.html` |
| Зар | Байхгүй |
| Насны ангилал | Хүчирхийлэл, мөрийтэй тоглоом, хэрэглэгч хоорондын чат байхгүй |
| Ангилал | Google: House & Home. Apple: Lifestyle |
| Эрүүл мэндийн апп уу? | Үгүй. Хөрсний тэмдэглэл, эрүүл мэндийн зөвлөгөө өгөхгүй |
| Шифрлэлт (Apple) | Зөвхөн HTTPS. `Info.plist`-д тэмдэглэсэн |

## 4. Шалгагчид өгөх тайлбар

Хуулж тавина:

> The app can be used without an account. On the first screen choose «Хэрэглэгчээр орох» (household) or «Админаар орох» (field team). Without signing in, all data stays on the device.
>
> Signing in is optional. It keeps a household's notes the same on several phones and lets the field team see them. To try it: household section → «Тэмдэглэл» → «Нэвтрэх, бүртгүүлэх». Use the address and the code below. No e-mail is sent to this address; the code is always the same.
> E-mail: (REVIEW_EMAIL) Code: (REVIEW_CODE)
>
> To delete the account: «Тэмдэглэл» → «Бүртгэл нээх» → «Бүртгэлээ устгах». You can sign in again with the same code afterwards.
>
> BioScan reads a printed colour card. No card is needed to review it: open the household section, tap «Картаар уншуулах», then «Картгүй бол жишээ карт дээр турших». The app reads a sample card and marks the result as a sample. To test the camera, open the card with «BioScan картаа нээж хэвлэх» on another screen or print it.
>
> The reading shows which printed colour step matches. The app states that it is preliminary, gives no concentration and makes no health claim.
>
> Field team section: Settings → «Демо орчин нээх» fills the map and dashboard with example data.

`REVIEW_EMAIL`, `REVIEW_CODE` хоёрыг Vercel-д тохируулж, дээрх хаалтын оронд бичнэ. Google Play-д **App access** хэсэгт мөн оруулна. Энэ бүртгэл хэзээ ч админ болохгүй тул жинхэнэ өрхийн мэдээллийг харахгүй. Шалгалт дууссаны дараа хоёр хувьсагчийг устгаж болно, шинэчлэл илгээх бүрд буцааж тохируулна.

Админы «Өрхүүд» хэсгийг шалгагч асуувал дэлгэцийн бичлэг өгнө.

## 5. Илгээхээс өмнөх сүүлийн шалгалт

- [ ] Хэвлэсэн жинхэнэ картыг 3-аас доошгүй өөр утсаар уншуулсан
- [ ] Сануулга апп хаалттай үед ирсэн
- [ ] Нислэгийн горимд бүх хэсэг нээгдсэн
- [ ] Нэвтэрч, хоёр утсан дээр ижил тэмдэглэл харагдсан
- [ ] Буруу тэмдэглэлээ нэг утсанд засаж, устгахад нөгөө утсанд мөн өөрчлөгдсөн
- [ ] «Асуудал мэдээлэх» захидал багийн хаягт ирсэн
- [ ] Туршилтын бүртгэлээ апп дотроос устгасан
- [ ] Шалгагчийн хаяг, кодоор нэвтэрсэн
- [ ] Нөөц файлыг өөр утсанд сэргээсэн
- [ ] Хуучин хувилбар дээр шинийг суулгахад тэмдэглэл хэвээр үлдсэн
- [ ] Камер, байршил, мэдэгдлийн зөвшөөрлөөс татгалзахад апп ажилласаар байсан
- [ ] Google-ийн хувь хүний данс бол 12 тестерээр 14 хоног дараалан хаалттай тест хийсэн
