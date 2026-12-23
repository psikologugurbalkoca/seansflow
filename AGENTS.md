# Yapay Zeka Kodlama Asistanı Kuralları (AGENTS.md)

Bu dosya, SeansFlow projesinde çalışan yapay zeka kodlama araçlarının (Google Antigravity vb.) uyması gereken mimari, güvenlik ve kalite standartlarını tanımlar.

## 1. Dizin ve Dosya Standartları
- Tüm uygulama kaynak kodları `src/` altında yer almalıdır (`src/app/`, `src/lib/`, `src/components/`, `src/db/`).
- Tüm birim (unit) ve entegrasyon testleri `tests/` altında yer almalıdır.
- Zorunlu dokümantasyon dosyaları `docs/` altında (`01_PRD.md`, `02_ARCHITECTURE.md`, `03_AI_WORKFLOW.md`, `04_TEST_REPORT.md`) tutulmalı ve belirlenen ana başlıklar değiştirilmemelidir.

## 2. Çekirdek İş Kuralları ve Hata Kodları
- **Çifte Randevu & Tampon Süre (Buffer) Koruması:** Aynı danışman için çakışan zaman dilimi veya zorunlu 15 dakikalık seans arası mola ihlali tespit edildiğinde işlem reddedilmeli ve `409 Conflict` HTTP kodu dönülmelidir.
- **24 Saat İptal Politikası:** Seans başlangıcına 24 saatten az kalan standart iptal taleplerinde `422 Unprocessable Entity` dönülmelidir (danışman/yönetici zorunlu iptal yetkisi hariç).
- **Geçmiş Tarih Koruması:** Geçmiş zaman dilimine randevu oluşturma talepleri `400 Bad Request` ile engellenmelidir.
- **Durum Makinesi:** Randevu durumları yalnızca geçerli geçişleri (`scheduled -> completed | cancelled | no_show`) kabul etmelidir.

## 3. Test ve Kalite Kuralları
- Her yeni API uç noktası veya iş kuralı için `tests/` altında mutlaka en az bir birim veya entegrasyon testi yazılmalıdır.
- Paralel (eşzamanlı) iki randevu isteğinde birinin `201 Created`, diğerinin `409 Conflict` döndüğünü doğrulayan test daima yeşil kalmalıdır.
- Her kod değişikliğinden sonra `npm run lint`, `npm test` ve `npm run build` komutları çalıştırılıp doğrulandıktan sonra commit atılmalıdır.

## 4. Güvenlik ve Gözlemlenebilirlik
- Hiçbir API anahtarı, token veya veritabanı parolası koda veya Git geçmişine gömülmemelidir; yalnızca `.env` (şablonu `.env.example`) üzerinden okunmalıdır.
- `/health` uç noktası uygulama ve veritabanı bağlantı durumunu JSON olarak dönmelidir.
- Kritik işlemler ve hatalar yapılandırılmış JSON formatında loglanmalı, hassas kişisel/seans notu içerikleri loglara yazılmamalıdır.

## 5. Git ve PR Süreci
- Doğrudan `main` dalına özellik kodu gönderilmemeli; her görev `feature/...` veya `chore/...` dalında geliştirilip Pull Request ile `main` dalına birleştirilmelidir.
