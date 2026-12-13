# Evaluasi Penjadwal Subak

Dibuat oleh `npm run evaluasi`. Parameter: {"kapasitas":8,"ttl":1,"biayaDingin":6,"biayaHangat":1,"biayaAntre":3,"rapatSetiap":360,"peluangTiru":0.3,"jumlahCoba":2,"tiru":true}.

### 30 tugas, kapasitas 8, rata-rata 5 benih, hari ke-10

| Cara | Biaya per hari | vs cron | vs pusat | Biaya per jalan | Beban puncak | Ambil dingin | Keadilan (Jain) | Rapat sampai 5% dari akhir |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| cron (semua di menit 0) | 46171 | 0.0% | 187.5% | 27.77 | 59.4 | 1042 | 0.80 | - |
| acak (jitter) | 21827 | -52.7% | 35.9% | 12.55 | 8.6 | 2923 | 0.87 | - |
| subak, mulai dari cron | 15175 | -67.1% | -5.5% | 9.10 | 11.2 | 1531 | 0.74 | 10.0 |
| subak, mulai dari acak | 16334 | -64.6% | 1.7% | 9.41 | 11.4 | 1637 | 0.75 | 8.2 |
| tanpa tiru (ablasi), mulai dari cron | 16183 | -64.9% | 0.8% | 9.68 | 13.8 | 1574 | 0.77 | 14.0 |
| pusat (tahu semuanya) | 16058 | -65.2% | 0.0% | 9.22 | 8.8 | 1771 | 0.75 | - |

### 60 tugas, kapasitas 8, rata-rata 5 benih, hari ke-10

| Cara | Biaya per hari | vs cron | vs pusat | Biaya per jalan | Beban puncak | Ambil dingin | Keadilan (Jain) | Rapat sampai 5% dari akhir |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| cron (semua di menit 0) | 171059 | 0.0% | 461.4% | 50.79 | 116.6 | 1267 | 0.78 | - |
| acak (jitter) | 40752 | -76.2% | 33.7% | 11.86 | 13.6 | 4944 | 0.84 | - |
| subak, mulai dari cron | 29620 | -82.7% | -2.8% | 8.73 | 13.0 | 2486 | 0.74 | 15.0 |
| subak, mulai dari acak | 31107 | -81.8% | 2.1% | 9.04 | 11.8 | 2866 | 0.74 | 8.8 |
| tanpa tiru (ablasi), mulai dari cron | 30264 | -82.3% | -0.7% | 8.93 | 13.8 | 2774 | 0.75 | 20.0 |
| pusat (tahu semuanya) | 30469 | -82.2% | 0.0% | 8.86 | 9.2 | 3264 | 0.73 | - |

### Kecepatan layanan asli (SQLite, 200 tugas)

1440 menit dunia (10944 jalan tugas, 4 rapat) diproses dalam 1475 ms, yaitu 976 menit dunia per detik. Server memakai 1 menit dunia per detik, jadi sisa waktunya sangat lega.
