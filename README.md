# SeansFlow — Psikolojik Danışmanlık Seans ve Randevu Yönetim Sistemi

## Proje Özeti
**SeansFlow**, psikolojik danışmanlık ve terapi merkezleri için geliştirilmiş; çifte randevu (double-booking) ve 15 dakikalık seans arası tampon süre (buffer) çakışmalarını PostgreSQL transaction + advisory lock katmanında engelleyen (`409 Conflict`), 24 saat danışan iptal politikasını (`422`) ve rol bazlı klinik not gizliliğini uygulayan, haftalık doluluk/gelmeme (no-show) analitiği sunan tam-yığın (full-stack) web uygulamasıdır.

## Canlı Erişim
- **Canlı Uygulama:** https://seansflow.vercel.app
- **Health Check:** https://seansflow.vercel.app/health
- **GitHub Actions CI:** https://github.com/psikologugurbalkoca/seansflow/actions

## Öne Çıkan Özellikler
- **Eşzamanlı Çakışma Koruması (`201 Created` vs `409 Conflict`):** PostgreSQL `pg_advisory_xact_lock` + kısmi benzersiz indeks ile paralel çifte randevu engeli.
- **15 Dakikalık Zorunlu Tampon (Buffer) Kuralı:** Seanslar arası dinlenme/not alma penceresi ihlallerinde `409 Conflict (BUFFER_CONFLICT)`.
- **24 Saat İptal Politikası & Durum Makinesi:** Danışanlar seansa 24 saatten az kala iptal edemez (`422`); uzman onayıyla gerekçeli iptal ve denetim kaydı (audit log) desteklenir.
- **Canlı İş Mantığı Simülatörü:** Arayüz üzerinden tek tıkla paralel çifte randevu (`201 + 409`) ve 15 dk tampon ihlali (`409`) testi.
- **Klinik Analitik & KVKK Farkındalığı:** Uzman bazlı haftalık doluluk, tamamlanma/no-show oranları ve yalnızca danışman rolüne açık klinik seans notları.

## Kurulum ve Çalıştırma

### Docker Compose (Önerilen — Tek Komut)
```bash
cp .env.example .env
docker compose up --build
```
Uygulama `http://localhost:3000` ve sağlık kontrolü `http://localhost:3000/health` adresinden açılır.

### Yerel Geliştirme (Node.js 22+)
```bash
npm ci
npm run dev
```

### Kalite Kontrol ve Testler
```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Dokümantasyon
- [Ürün Gereksinim Dokümanı (PRD)](docs/01_PRD.md)
- [Sistem Mimarisi, ERD ve ADR'ler](docs/02_ARCHITECTURE.md)
- [Yapay Zeka Kullanım ve Hata Günlüğü](docs/03_AI_WORKFLOW.md)
- [Test ve Kalite Güvencesi Raporu](docs/04_TEST_REPORT.md)
- [YZ Asistan Kuralları](AGENTS.md)
