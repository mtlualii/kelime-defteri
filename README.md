# Kelime Defteri

Telefona kurulabilen (PWA) kelime defteri: bilmediğin kelimeyi hangi dilde olursa olsun yaz,
seçtiğin dillerde (en çok konuşulan 10 dil + Almanca, Türkçe; varsayılan İngilizce · Almanca · Türkçe) karşılığı ve örnek cümlesiyle kaydedilir; aralıklı tekrarla
(1-3-7-15-30-60-120-365 gün) sorulur; her gün seçtiğin saatte (varsayılan 08:35) telefona bildirim gelir.

## Nasıl çalışır

- `public/` — uygulamanın kendisi (tek sayfa, çevrimdışı çalışır, ana ekrana eklenir). Kelimeler telefonda saklanır.
- `src/worker.js` — Cloudflare Worker: `/api/translate` (Anthropic API, `claude-opus-5-5`), `/api/sync` (yedek),
  `/api/subscribe` (push aboneliği), 5 dakikada bir cron; telefonun saatine göre seçilen saatte Web Push.
- Günün kelimesi: bir gün hiç kelime eklenmezse ertesi sabahki cron, mevcut kelimelerle ilgili yeni bir kelime ekler (Ayarlar'dan kapatılabilir; `POST /api/settings {autoWord}`).
- Tüm sunucu verisi tek bir Durable Object'te (SQLite, ücretsiz plan). VAPID anahtarları ilk kullanımda üretilir.

## Kurulum (bir kez)

1. Cloudflare → Workers & Pages → Create → **Import a repository** → bu repoyu seç.
   Build command boş, deploy command `npx wrangler deploy`. İlk deploy bittiğinde `https://kelime-defteri.<hesap>.workers.dev` adresi çıkar.
2. Worker → Settings → **Variables and Secrets** → iki **Secret** ekle:
   - `APP_TOKEN`: uygulamada bir kez gireceğin şifre (sen uydur).
   - `ANTHROPIC_API_KEY`: console.anthropic.com → API Keys.
   Sonra **Deploy** (değişkenler yeni deploy'da geçerli olur).
3. Telefonda adresi aç → Paylaş → **Ana Ekrana Ekle** → uygulamayı ana ekrandan aç → şifreyi gir → Liste → Ayarlar → **Bildirimleri aç**.

`GET /api/health` hangi secret'ın eksik olduğunu gösterir.

## Geliştirme

```bash
npm install
cp .dev.vars.example .dev.vars   # APP_TOKEN, ANTHROPIC_API_KEY
npm run dev                      # http://127.0.0.1:8787
npm test                         # tüm regresyon testleri (~75 sn); `npm test -- tts` yalnızca isminde tts geçenler
```

**Kural:** her değişiklik birleştirilmeden önce `npm test` geçmeli. GitHub'daki "Regression tests" işi her PR'da
aynı testleri çalıştırır; kırmızıyken birleştirilmez. Yeni özellik kendi testini `test/run.mjs` listesine ekler,
eski testler silinmez/gevşetilmez. Ayrıntı: `CLAUDE.md`.

`public/index.html` elle düzenlenir; `port.py` yalnızca ilk taşımada kullanıldı.

## Birlikte kullanılan kelime (collocation)

Bir kelimenin tekrar aralığı 14 güne (merdivendeki "15. gün" basamağına) ulaşınca sunucu, o kelimeyle en sık
birlikte kullanılan fiil/sıfat/zarfı yeni bir kelime olarak ekler (`link: 'colloc'`, `from: <kaynak id>`, 🔗).
5 dakikalık cron her çalışmada en fazla 3 kelime işler; deploy sonrası ilk çalışmalar 14 günü geçmiş eski
kelimeleri de tamamlar. Her kaynak kelime bir kez işlenir (DO storage `collocDone`).
`GET /api/collocations` bekleyenleri gösterir, `POST /api/collocations?max=N` hemen çalıştırır.
Listede bir kelime açılınca "Connected words" ağacı kaynak kelimeyi ve ondan türeyenleri gösterir.

## Sharing with invite codes (v36)

Settings → "Share the app" (only with the owner's APP_TOKEN): type a name, tap Invite, and send the text it
shares (link + code). Each guest enters their code once and gets their own notebook on the server (their own
Durable Object `u:<id>`), with their own settings and notifications. Translations run on the owner's
ANTHROPIC_API_KEY, limited per guest per day (default 40, changeable in Settings). Revoke stops a code at once.
The owner's data stays in the `main` Durable Object, unchanged. Test: `test/invite-e2e.mjs`.
