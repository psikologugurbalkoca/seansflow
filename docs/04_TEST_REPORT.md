# Test ve Kalite Güvencesi Raporu — SeansFlow

## Test Stratejisi
SeansFlow kalite güvencesi üç katmanlı otomatik doğrulama stratejisi üzerine kuruludur:

1. **Statik Analiz ve Tip Güvenliği:**
   - **ESLint (`eslint-config-next` + TypeScript kuralları):** `src/` ve `tests/` dizinlerinde kod standartları ve potansiyel React/Next.js hatalarını denetler.
   - **TypeScript (`tsc --noEmit`):** Sıkı tip denetimi (`strict: true`) ile derleme öncesi tip tutarlılığını doğrular.
2. **Birim Testleri (`tests/rules.test.ts`):**
   - Harici I/O olmadan çekirdek klinik kurallarını test eder: İstanbul (`UTC+3`) saat dilimi dönüşümü, doğrudan çakışma (`SLOT_CONFLICT`), 15 dakikalık tampon süre ihlali (`BUFFER_CONFLICT`), randevu durum makinesi geçiş matrisi, 24 saat danışan iptal politikası ve çalışma takvimi sınırları.
3. **Entegrasyon, Eşzamanlılık ve Sağlık Testleri (`tests/appointments.integration.test.ts`, `tests/health.test.ts`):**
   - Gerçek Next.js API uç noktalarını PostgreSQL motoruna (yerelde `PGlite`, GitHub Actions CI'da gerçek **`postgres:16-alpine`** servis konteyneri) karşı uçtan uca çalıştırır.
   - Özellikle aynı uzman + saat dilimine `Promise.all` ile gönderilen **iki paralel `POST /api/appointments` isteğinin birinin `201 Created`, diğerinin `409 Conflict` döndüğünü** ve veritabanında yalnızca 1 kayıt oluştuğunu doğrular.
4. **Konteyner & `/health` Smoke Testi (CI):**
   - GitHub Actions CI hattında üretim `Dockerfile` imajı derlenir, PostgreSQL 16 ile ayağa kaldırılır ve `GET /health` ucunun HTTP `200` + `"status":"ok"` döndüğü doğrulanır.

## Çalıştırma Komutları
```bash
# 1. Bağımlılıkları kurun
npm ci

# 2. Linter ve statik tip kontrolü
npm run lint
npm run typecheck

# 3. Birim ve entegrasyon testleri (DATABASE_URL yoksa gömülü PGlite ile çalışır)
npm test

# Gerçek PostgreSQL sunucusuna karşı çalıştırmak için:
DATABASE_URL=postgresql://seansflow:seansflow@localhost:5432/seansflow npm test

# 4. Üretim derlemesi
npm run build

# 5. Docker ile tek komutla ayağa kaldırma
docker compose up --build
```

## Test Sonuçları
Son doğrulama koşusunda **3 test dosyasında toplam 14/14 test başarıyla geçmiştir (%100 başarı)**:

| Test Dosyası | Kapsam | Sonuç |
| :--- | :--- | :---: |
| `tests/rules.test.ts` | TSİ saat dilimi, direkt çakışma, 15 dk buffer sınırı, durum makinesi, 24 saat iptal politikası, çalışma saati sınırları | **6 / 6 Geçti** |
| `tests/appointments.integration.test.ts` | Randevu oluşturma + slot güncelleme (`201`), paralel çifte randevu (`201 + 409`), 15 dk buffer ihlali (`409`), geçmiş tarih/mesai dışı (`400`), 24 saat iptal (`422`) ve uzman onayı (`200`), rol yetkileri (`403`) + not ekleme (`201`), analitik hesaplama (`200`) | **7 / 7 Geçti** |
| `tests/health.test.ts` | `GET /health` uç noktası HTTP `200`, `status: "ok"` ve veritabanı gecikme ölçümü | **1 / 1 Geçti** |

- **ESLint (`npm run lint`):** 0 hata, 0 uyarı
- **TypeScript (`npm run typecheck`):** 0 hata
- **Next.js Build (`npm run build`):** Başarılı (`standalone` çıktı oluşturuldu)
- **GitHub Actions CI:** `Lint, Typecheck & PostgreSQL Tests` (PostgreSQL 16) + `Docker Build & /health Smoke Test` işlerinin her ikisi de yeşil (`passing`).

## Bilinen Kısıtlar
- Mevcut otomatik testler API ve iş mantığı katmanını (Next.js route handler + PostgreSQL) kapsamaktadır; tam tarayıcı tabanlı görsel uçtan uca (Playwright/Cypress) testleri MVP kapsamında yer almamaktadır ve gelecek sürümde eklenebilir.
- Rol geçişi demo kolaylığı amacıyla oturum açma/JWT olmadan arayüz seçicisiyle simüle edilmektedir; çok kullanıcılı üretim klinik kurulumunda gerçek kimlik doğrulama (NextAuth / JWT) ve alan düzeyi şifreleme eklenmesi önerilir.
