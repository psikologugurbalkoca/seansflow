# Sistem Mimarisi ve Tasarım — SeansFlow

## Sistem Mimarisi
SeansFlow, **Next.js (App Router)** üzerinde TypeScript ile geliştirilmiş tek katmanlı tam-yığın (full-stack) bir web uygulamasıdır. İstemci arayüzü (`React + Tailwind CSS`), REST API uç noktaları (`src/app/api/**` ve `src/app/health/route.ts`), iş mantığı servisleri (`src/lib/services/**`) ve veritabanı erişim katmanı (`src/db/**`, Drizzle ORM) temiz sorumluluk ayrımıyla düzenlenmiştir.

```mermaid
flowchart LR
    Client["Tarayıcı / Web İstemcisi\n(React + Tailwind CSS)"] -->|"HTTPS / JSON"| NextApp["Next.js App Router\n(API Routes & SSR)"]
    NextApp -->|"GET /health"| Health["Health & Readiness\nKontrolü"]
    NextApp --> Service["SeansFlow İş Mantığı\n(Çakışma, Buffer, 24s İptal,\nDurum Makinesi)"]
    Service --> Logger["Yapılandırılmış JSON\nLogger"]
    Service --> Lock["PostgreSQL Transaction &\nAdvisory Lock"]
    Lock --> DB[("PostgreSQL\n(Canlı: Neon / CI: PG16 /\nYerel Test: PGlite)")]
    Health --> DB
```

### Katman Sorumlulukları
- **Sunum Katmanı (`src/app/page.tsx`, `src/components/`):** Danışman ve Danışan görünümleri, müsait slot seçici, randevu listesi, durum geçişleri, klinik not çekmecesi, analitik kartlar ve canlı çakışma simülatörü.
- **API Katmanı (`src/app/api/`, `src/app/health/`):** Zod ile gelen istek şeması doğrulaması, HTTP durum kodu eşlemesi (`200`, `201`, `400`, `404`, `409`, `422`, `500`) ve yapılandırılmış hata yanıtları.
- **İş Mantığı Katmanı (`src/lib/domain/` & `src/lib/services/`):** Randevu zaman penceresi doğrulaması, 15 dk tampon süre (buffer) çakışma algılayıcısı, 24 saat iptal politikası, durum makinesi geçiş matrisi ve doluluk/no-show analitik hesaplayıcısı.
- **Veri Katmanı (`src/db/`):** Drizzle ORM PostgreSQL şeması, idempotent şema/seed başlatıcısı, `pg` (üretim/CI) ve `PGlite` (sıfır bağımlılıklı yerel test) çift sürücü adaptörü.

## Veritabanı Şeması (ERD)
```mermaid
erDiagram
    USERS ||--o{ THERAPIST_SCHEDULES : "tanimlar"
    USERS ||--o{ APPOINTMENTS : "danisman_olarak"
    USERS ||--o{ APPOINTMENTS : "danisan_olarak"
    APPOINTMENTS ||--o{ SESSION_NOTES : "icerir"
    APPOINTMENTS ||--o{ AUDIT_LOGS : "kaydeder"

    USERS {
        text id PK
        text full_name
        text email UK
        text role "therapist | client | admin"
        text specialty
        timestamp created_at
    }

    THERAPIST_SCHEDULES {
        text id PK
        text therapist_id FK
        integer day_of_week "0-6"
        integer start_minute "orn 540 = 09:00"
        integer end_minute "orn 1080 = 18:00"
        boolean is_active
    }

    APPOINTMENTS {
        text id PK
        text therapist_id FK
        text client_id FK
        timestamp start_time
        timestamp end_time
        text session_type "online | in_person"
        text status "scheduled | completed | cancelled | no_show"
        text cancel_reason
        timestamp created_at
        timestamp updated_at
    }

    SESSION_NOTES {
        text id PK
        text appointment_id FK
        text author_id FK
        text summary
        text follow_up_plan
        timestamp created_at
    }

    AUDIT_LOGS {
        text id PK
        text appointment_id FK
        text actor_role
        text action
        text detail
        timestamp created_at
    }
```

## API Özeti

| Yöntem | Uç Nokta | Açıklama | Başarılı / Hata Kodları |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Uygulama ayakta kalma ve PostgreSQL bağlantı kontrolü | `200 OK`, `503 Service Unavailable` |
| `GET` | `/api/bootstrap` | Danışmanlar, danışanlar, çalışma takvimleri, randevular ve analitik özeti tek istekte döner | `200 OK` |
| `GET` | `/api/slots?therapistId=...&date=YYYY-MM-DD` | Seçilen uzman ve gün için 50 dk + 15 dk buffer dikkate alınarak müsait/dolu slot listesi | `200 OK`, `400 Bad Request`, `404 Not Found` |
| `GET` | `/api/appointments` | Tüm randevuları (isteğe bağlı `therapistId`, `status` filtreleriyle) ve not/log özetlerini listeler | `200 OK` |
| `POST` | `/api/appointments` | Yeni randevu oluşturur (transaction + advisory lock ile çifte randevu ve 15 dk buffer kontrolü) | `201 Created`, `400 Bad Request`, `404 Not Found`, `409 Conflict` |
| `PATCH` | `/api/appointments/[id]/status` | Randevu durumunu günceller (`completed`, `cancelled`, `no_show`); 24 saat iptal kuralını denetler | `200 OK`, `400 Bad Request`, `404 Not Found`, `422 Unprocessable Entity` |
| `POST` | `/api/appointments/[id]/notes` | Seansa uzman özet notu ve takip planı ekler | `201 Created`, `400 Bad Request`, `403 Forbidden`, `404 Not Found` |
| `GET` | `/api/analytics` | Toplam seans, tamamlanma/iptal/no-show oranları ve uzman bazlı haftalık doluluk istatistikleri | `200 OK` |

## Mimari Kararlar (ADR)

### ADR-01: Eşzamanlı Randevu Çakışmalarını (Race Condition) Önlemek İçin PostgreSQL Transaction + Advisory Lock Kullanımı
- **Bağlam:** Aynı danışmanın aynı saat dilimine veya 15 dakikalık tampon (buffer) aralığına milisaniyeler içinde iki paralel `POST /api/appointments` isteği geldiğinde, yalnızca uygulama katmanında `SELECT` sonrası `INSERT` yapmak "check-then-act" yarış durumuna (race condition) yol açar ve iki randevu birden kaydedilebilir.
- **Karar:** Randevu oluşturma işlemi PostgreSQL transaction bloğu içinde danışman kimliğine özgü işlem-kapsamlı kilit (`pg_advisory_xact_lock(hashtext(therapist_id))`) ile serileştirilir; ardından aktif randevularla `[start_time - 15dk, end_time + 15dk]` aralığında çakışma taraması yapılıp çakışma yoksa ekleme gerçekleştirilir. Ayrıca aynı `(therapist_id, start_time)` için aktif randevularda kısmi benzersiz indeks (`UNIQUE INDEX ... WHERE status = 'scheduled'`) ikincil güvenlik ağı olarak tanımlanır.
- **Gerekçe:** Hem tam zaman çakışması hem de dinamik 15 dakikalık buffer çakışması eşzamanlı isteklerde %100 deterministik biçimde engellenir; paralel testlerde bir istek `201 Created`, diğeri kesin olarak `409 Conflict` alır.

### ADR-02: Ücretsiz Bulutta Sıfır Uyku Gecikmesi İçin Next.js Full-Stack + Vercel + Neon PostgreSQL Mimarisi
- **Bağlam:** Projenin 7/24 dışarıdan erişilebilir, `/health` ucuna hızlı yanıt veren ve tek `Dockerfile` ile de taşınabilir olması gerekmektedir. Ücretsiz konteyner platformlarının bazıları (örn. Render free tier) 15 dakika hareketsizlikte uykuya geçip 30–60 saniye cold-start gecikmesi yaşatmaktadır.
- **Karar:** Uygulama Next.js (App Router, `output: "standalone"`) + TypeScript ile geliştirilip canlıda **Vercel + Neon PostgreSQL** üzerinde barındırılır; taşınabilirlik ve CI doğrulaması için çok aşamalı (multi-stage) `Dockerfile` ve `docker-compose.yml` sağlanır.
- **Gerekçe:** Vercel üzerinde canlı URL ve `/health` ucu uyku gecikmesi olmadan anında yanıt verir, Neon ücretsiz planda gerçek PostgreSQL sunar ve aynı kod tabanı Docker konteynerinde hiçbir değişiklik yapılmadan çalışır.

### ADR-03: Gerçek PostgreSQL Paritesiyle Sıfır Bağımlılıklı Test İçin Çift Sürücülü Drizzle ORM (`pg` + `PGlite`)
- **Bağlam:** Birim ve entegrasyon testlerinin yerel geliştirici makinesinde Docker kurulu olmadan da hızlıca çalışabilmesi, ancak üretim ve GitHub Actions CI ortamında gerçek PostgreSQL sunucusuyla birebir aynı SQL diyalektini kullanması istenmektedir.
- **Karar:** `DATABASE_URL` bir PostgreSQL adresi (`postgres://` veya `postgresql://`) olduğunda `drizzle-orm/node-postgres` (`pg`), belirtilmediğinde veya `pglite://` olduğunda WebAssembly tabanlı gerçek PostgreSQL motoru olan `@electric-sql/pglite` (`drizzle-orm/pglite`) kullanılır.
- **Gerekçe:** SQLite/PostgreSQL diyalekt farkından kaynaklanan sahte-yeşil test riski tamamen ortadan kalkar; `pg_advisory_xact_lock`, kısmi indeksler ve zaman aralığı sorguları hem yerelde hem CI PostgreSQL servisinde hem de canlı Neon veritabanında birebir aynı şekilde çalışır.
