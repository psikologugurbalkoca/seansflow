# Yapay Zeka Kullanım ve Hata Günlüğü — SeansFlow

## Kullanılan YZ Araçları
Bu projede uçtan uca geliştirme, mimari planlama, kod üretimi, test yazımı ve CI/CD doğrulaması için **Google Antigravity** kullanılmıştır:

| Aşama | Kullanım Amacı |
| :--- | :--- |
| **Gereksinim & Kriter Analizi** | Proje fikri seçimi için 6 kriterli 100 puanlık değerlendirme matrisi oluşturma, `docs/01_PRD.md` kullanıcı hikayeleri ve kapsam sınırlarını netleştirme. |
| **Mimari & Şema Tasarımı** | Mermaid sistem mimarisi ve ERD diyagramları, 3 ADR kaydı ve Drizzle ORM PostgreSQL şemasının (`src/db/schema.ts`) kurgulanması. |
| **Çekirdek Backend & Arayüz** | Çakışma kilidi (`pg_advisory_xact_lock`), 15 dk tampon süre denetimi, 24 saat iptal politikası, `/health` ucu ve Next.js + Tailwind etkileşimli kontrol panelinin üretimi. |
| **Test, Docker & CI/CD** | Vitest birim/paralel çakışma testleri, multi-stage `Dockerfile`, `docker-compose.yml` ve PostgreSQL 16 servis konteynerli GitHub Actions iş akışı. |

Proje boyunca kök dizindeki `AGENTS.md` kural dosyası aktif bağlam olarak kullanılmış; her özellik `feature/...` dallarında geliştirilip Pull Request ile `main` dalına alınmıştır.

## Başarılı Prompt Örnekleri

### Örnek 1: Kriter Tabanlı Proje Seçimi ve Rubrik Hizalaması
- **Prompt:** *"Proje konusu/fikri henüz yok. Ödevin 100 puanlık otomatik değerlendirme rubriğini, tek kişiyle 7 günde tamamlanabilirliği ve canlı demo etkisini esas alarak değerlendirme kriterleri belirle, 4 proje fikrini puanla ve en güçlü adayı gerekçesiyle öner."*
- **Sonuç:** 6 kriterli puanlama tablosu ile **SeansFlow (96/100)** seçildi; çifte randevu (`409`), tampon süre (`409`) ve 24 saat iptal (`422`) iş kuralları daha tek satır kod yazılmadan netleştirildi.

### Örnek 2: Eşzamanlı Çakışma Koruması ve Çift Sürücülü Veritabanı Tasarımı
- **Prompt:** *"Aynı psikolog ve zaman dilimine paralel gelen iki `POST /api/appointments` isteğinden birinin `201 Created`, diğerinin `409 Conflict` dönmesini PostgreSQL advisory lock ile garantile. Hem canlıda/CI'da gerçek PostgreSQL (`pg`) hem de Docker olmayan yerel ortamda gerçek Postgres diyalektiyle (`PGlite`) çalışan Drizzle katmanı tasarla."*
- **Sonuç:** `src/db/client.ts` ve `src/lib/services/appointments.ts` tek PostgreSQL şemasıyla hem yerelde hem CI PostgreSQL 16 servisinde hem de canlı Neon veritabanında birebir aynı sonucu veren deterministik yapıda üretildi.

### Örnek 3: Canlı Demo İçin Etkileşimli Çakışma Simülatörü
- **Prompt:** *"Demo videosunda iş mantığını ve hata senaryolarını doğrudan canlı URL üzerinden göstermek için arayüze Danışman/Danışan rol geçişi, tek tıkla paralel çifte randevu (`201 + 409`) testi ve 15 dk tampon süre ihlali (`409`) doğrulayıcısı ekle."*
- **Sonuç:** `src/components/SeansFlowDashboard.tsx` içinde harici araç (Postman/curl) açmadan tarayıcıdan gerçek `Promise.all` paralel istekleriyle `201 Created` + `409 Conflict` sonucunu gösteren doğrulayıcı kartı eklendi.

## YZ Hataları ve İnsan Müdahalesi

### Vaka 1: TypeScript Type-Guard Daraltma (Narrowing) Hatası (`src/db/client.ts`)
- **Sorun:** İlk kod üretiminde `function isPostgresUrl(url: string | undefined): url is string` tip koruyucusu kullanıldı. `if (isPostgresUrl(url))` dalının dışına (`else`) düşüldüğünde TypeScript derleyicisi `url` değişkenini `never` tipine daralttı ve `url.startsWith("pglite://")` satırında derleme hatası (`TS2339`) verdi.
- **Tespit:** `AGENTS.md` kuralı gereği PR öncesi çalıştırılan `npm run typecheck` (`tsc --noEmit`) adımı hatayı anında yakaladı.
- **Müdahale ve Çözüm:** Tip koruyucu dönüş tipi `boolean` olarak sadeleştirilip açık `if (url && isPostgresUrl(url))` kontrolüne geçildi; `typecheck` sıfır hatayla geçti.

### Vaka 2: Tek Bağlantılı `PGlite` Üzerinde Paralel `db.transaction()` Riski
- **Sorun:** Gerçek PostgreSQL (`pg.Pool`) paralel `Promise.all` isteklerinde her işlem için ayrı havuz bağlantısı açarken, WebAssembly tabanlı `PGlite` tek bağlantı üzerinden çalışır. Paralel testlerde korumasız çağrılan eşzamanlı `db.transaction()` çağrıları iç içe `BEGIN` çakışmasına yol açma riski taşıyordu.
- **Tespit:** Mimari inceleme ve eşzamanlılık testi tasarımında sürücü davranışı farkı erken fark edildi.
- **Müdahale ve Çözüm:** `src/db/client.ts` içine `runInTransaction()` soyutlaması eklendi: `postgres` sürücüsünde paralel `Pool` + `pg_advisory_xact_lock` doğrudan çalışırken, `pglite` sürücüsünde işlemler güvenli bir promise kuyruğundan geçirildi. Böylece `tests/appointments.integration.test.ts` içindeki paralel test hem yerelde hem GitHub Actions PostgreSQL 16 servisinde kararlı biçimde yeşil geçti.

### Vaka 3: Sunucu Saat Dilimi (UTC vs TSİ / `UTC+3`) Tutarsızlığı ve `tsconfig.tsbuildinfo` İzlenmesi
- **Sorun:** Yerel geliştirme ortamı `Europe/Istanbul (UTC+3)` iken GitHub Actions ve Vercel sunucuları `UTC` saat diliminde çalışır; varsayılan `Date.getHours()` kullanımı çalışma saatlerinin (`09:00–18:00`) canlıda 3 saat kaymasına neden olabilirdi. Ayrıca ilk derleme sonrası oluşan `tsconfig.tsbuildinfo` önbellek dosyası yanlışlıkla PR #2'ye dahil oldu.
- **Tespit:** Saat dilimi sınırı gözden geçirmesi ve `git log --stat` incelemesiyle her iki sorun tespit edildi.
- **Müdahale ve Çözüm:** Tüm çalışma saati ve slot hesaplamaları `src/lib/domain/rules.ts` içinde sabit `ISTANBUL_OFFSET_MINUTES = 180` ile deterministik hale getirildi; `*.tsbuildinfo` `.gitignore` listesine eklenerek PR #3'te depodan temizlendi.
