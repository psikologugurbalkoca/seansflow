# Ürün Gereksinim Dokümanı (PRD) — SeansFlow

## Problem
Bağımsız çalışan psikologlar ve küçük/orta ölçekli psikolojik danışmanlık merkezleri, seans planlamasını çoğunlukla telefon, WhatsApp veya manuel takvim notlarıyla yürütmektedir. Bu dağınık süreç dört temel operasyonel probleme yol açar:

1. **Çifte Randevu (Double-Booking) ve Tampon Süre İhlali:** Aynı uzmanın aynı saat dilimine yanlışlıkla birden fazla danışan yazılması veya 50 dakikalık terapi seansları arasında gerekli olan **15 dakikalık zorunlu dinlenme/not alma (buffer) süresinin** unutulması.
2. **Son Dakika İptalleri ve Gelmeme (No-Show) Kaybı:** Seansa 24 saatten az kala yapılan kontrolsüz iptaller nedeniyle uzman takviminde verimsiz boşlukların oluşması ve gelmeme oranlarının ölçülememesi.
3. **Seans Durum ve Özet Takibinin Kopukluğu:** Hangi seansın tamamlandığı, iptal edildiği veya danışanın gelmediği bilgisinin tek bir yerden izlenememesi; kısa klinik özetlerin düzenli tutulamaması.
4. **Görünürlük Eksikliği:** Haftalık/aylık uzman doluluk oranı ve gelmeme (no-show) istatistiklerinin hızlıca raporlanamaması.

**SeansFlow**, bu sorunları çözmek üzere veritabanı ve iş mantığı düzeyinde çakışma korumalı, şeffaf durum takipli ve hızlı analitik sunan bir **Psikolojik Danışmanlık Seans ve Randevu Yönetim Sistemi** sunar.

## Hedef Kitle
- **Birincil Kullanıcılar (Psikolog / Uzman Danışmanlar):** Haftalık çalışma saatlerini yöneten, gelen randevuları görüntüleyen, seans durumlarını güncelleyen (`Tamamlandı`, `İptal`, `Gelmedi`), seans sonrası kısa yapılandırılmış özet notu kaydeden ve doluluk raporlarını izleyen uzmanlar.
- **İkincil Kullanıcılar (Danışanlar):** Uzmanın müsait zaman dilimlerini görüp çakışmasız şekilde online/yüz yüze seans randevusu oluşturan ve iptal politikası (24 saat kuralı) çerçevesinde kendi randevusunu yöneten bireyler.

## Kullanıcı Hikayeleri
- **US-01 (Randevu Oluşturma):** Bir **danışan** olarak, seçtiğim psikoloğun müsait saat dilimine 50 dakikalık seans randevusu oluşturmak istiyorum; böylece telefon trafiği olmadan hızlıca yerimi ayırtabilirim.
- **US-02 (Çakışma & Tampon Süre Koruması):** Bir **psikolog** olarak, sistemin aynı saat dilimine veya önceki/sonraki seansın 15 dakikalık tampon süresine denk gelen çakışmalı talepleri otomatik reddetmesini (`409 Conflict`) istiyorum; böylece çifte randevu ve seanslar arası yığılma yaşamam.
- **US-03 (24 Saat İptal Politikası):** Bir **psikolog** olarak, danışanların seansa 24 saatten az süre kala standart iptal yapmasının sistem tarafından engellenmesini (`422 Unprocessable Entity`), ancak uzman yetkisiyle zorunlu iptal yapılabilmesini istiyorum; böylece klinik iptal politikası tutarlı uygulanır.
- **US-04 (Seans Durum Güncelleme):** Bir **psikolog** olarak, planlanmış bir seansı `Tamamlandı`, `İptal` veya `Gelmedi (No-Show)` durumlarına yalnızca geçerli iş kuralları dahilinde taşımak istiyorum; böylece klinik geçmişi hatasız tutulur.
- **US-05 (Seans Notu Kaydı):** Bir **psikolog** olarak, tamamlanan veya planlanan bir seansa yalnızca uzman görünümünde erişilebilen kısa klinik özet ve takip hedefi eklemek istiyorum; böylece bir sonraki seansa hazırlıklı girebilirim.
- **US-06 (Doluluk & Gelmeme Analitiği):** Bir **psikolog / klinik yöneticisi** olarak, toplam seans, tamamlanma oranı, gelmeme (no-show) yüzdesi ve uzman bazlı haftalık doluluk metriklerini tek ekranda görmek istiyorum; böylece kapasite planlaması yapabilirim.
- **US-07 (Eşzamanlılık Doğrulaması):** Bir **sistem değerlendiricisi** olarak, aynı slota eşzamanlı iki randevu talebi gönderildiğinde yalnızca birinin başarılı (`201 Created`), diğerinin çakışma hatasıyla (`409 Conflict`) sonuçlandığını hem arayüzden hem API üzerinden gözlemlemek istiyorum.

## MVP Kapsamı
4–5 haftalık dönem projesi çerçevesinde canlıya alınacak çekirdek MVP özellikleri:

1. **Uzman & Çalışma Takvimi Yönetimi:** Seed edilmiş örnek psikologlar, danışanlar ve haftalık çalışma gün/saat aralıkları (`09:00–18:00` gibi).
2. **Müsait Slot Hesaplama Motoru:** Seçilen uzman ve tarih için mevcut randevuları + 15 dk tampon süreyi düşerek yalnızca müsait seans slotlarını hesaplama.
3. **Çakışma Korumalı Randevu API ve Arayüzü:**
   - Eşzamanlı (concurrent) isteklerde PostgreSQL transaction + advisory lock ile atomik çakışma kontrolü (`201 Created` vs `409 Conflict`).
   - 15 dakikalık zorunlu mola (buffer) ihlali kontrolü (`409 Conflict`).
   - Geçmiş tarihe ve çalışma saati dışına randevu engeli (`400 Bad Request`).
4. **Seans Durum Makinesi ve 24 Saat İptal Kuralı:** `scheduled -> completed | cancelled | no_show` geçiş doğrulaması; 24 saatten az kalan danışan iptallerinde `422 Unprocessable Entity`.
5. **Klinik Seans Notları ve İşlem Günlüğü (Audit Log):** Uzman rolüne özel seans notu ekleme/listeleme ve kritik randevu hareketlerinin denetim kaydı.
6. **Canlı Analitik Özet ve Etkileşimli Çakışma Simülatörü:** Toplam/tamamlanan/iptal/no-show kartları, uzman bazlı doluluk çubukları ve demoda tek tıkla paralel çifte rezervasyon (`201` + `409`) testi yapan simülatör.
7. **Gözlemlenebilirlik ve Operasyon:** `GET /health` durum kontrol ucu, yapılandırılmış JSON loglama, `Dockerfile`, `docker-compose.yml` ve yeşil geçen GitHub Actions CI/CD hattı.

## Kapsam Dışı
Bu MVP sürümünde bilinçli olarak kapsam dışında bırakılan özellikler:
- Online ödeme / sanal POS / faturalandırma entegrasyonu.
- SMS, WhatsApp veya e-posta (SMTP) hatırlatma bildirimleri.
- Canlı görüntülü görüşme (WebRTC / Zoom) gömülü video modülü.
- Harici OAuth / e-Devlet kimlik doğrulama ve çoklu klinik (multi-tenant) şube mimarisi.
- Yerel mobil uygulama (iOS/Android); bunun yerine tam duyarlı (responsive) web arayüzü sunulur.
