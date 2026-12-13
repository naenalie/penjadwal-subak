import { pilihApi, GalatApi } from './api.js?v=3';

const $ = (s) => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const WARNA = ['#1f1d1a', '#c2410c', '#3f6212', '#1e40af', '#92400e', '#0f766e', '#6b21a8', '#a16207'];

let api;
let sumber = {}; // id -> label
let warna = {}; // id -> colour
let tugasSemua = [];
const sudahLog = new Set();

function el(tag, attrs = {}, teks) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (teks !== undefined) e.textContent = teks;
  return e;
}
function svg(tag, attrs = {}, teks) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (teks !== undefined) e.textContent = teks;
  return e;
}
const jamDari = (menit) => {
  const m = ((menit % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

function pesan(teks, galat = false) {
  const p = $('#pesan');
  p.textContent = teks;
  p.classList.toggle('galat', galat);
}
function tangani(e) {
  if (e instanceof GalatApi) {
    const kolom = e.galat.kolom ? ' ' + Object.entries(e.galat.kolom).map(([k, v]) => `${k} ${v}`).join('. ') : '';
    pesan(`${e.message}.${kolom}`, true);
  } else {
    pesan(`Ada masalah: ${e.message}`, true);
  }
}

// ------------------------------------------------------------------ papan
function gambarPapan(dunia) {
  const papan = $('#papan');
  const W = 600, H = 230, bawah = 20, kiri = 22;
  const lebarKolom = (W - kiri) / 60;
  const kap = dunia.parameter.kapasitas;
  const puncak = Math.max(kap * 2, ...dunia.papan.map((k) => k.beban));
  const sy = (H - bawah - 8) / puncak;
  const byId = new Map(tugasSemua.map((t) => [t.id, t]));
  papan.setAttribute('viewBox', `0 0 ${W} ${H}`);
  papan.replaceChildren();

  for (const k of dunia.papan) {
    const x = kiri + k.menit * lebarKolom;
    let y = H - bawah;
    for (const id of k.tugas) {
      const t = byId.get(id);
      if (!t) continue;
      const h = t.berat * sy;
      y -= h;
      const r = svg('rect', { x: x + 1, y: y + 0.5, width: Math.max(lebarKolom - 2, 1), height: Math.max(h - 1, 0.5), fill: warna[t.sumber[0]] || '#1f1d1a' });
      r.append(svg('title', {}, `${t.nama} (${t.namaSubak}), berat ${t.berat}, sumber ${t.sumber.map((s) => sumber[s]).join(', ')}`));
      papan.append(r);
    }
    if (k.beban > kap) {
      papan.append(svg('text', { x: x + lebarKolom / 2, y: Math.max(y - 3, 10), 'text-anchor': 'middle', style: 'fill:#c2410c' }, k.beban));
    }
    if (k.menit % 10 === 0) papan.append(svg('text', { x: x + 1, y: H - 6 }, `:${String(k.menit).padStart(2, '0')}`));
  }
  const yk = H - bawah - kap * sy;
  papan.append(svg('line', { x1: kiri, x2: W, y1: yk, y2: yk, stroke: '#c2410c', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
  papan.append(svg('text', { x: 0, y: yk + 3 }, kap));
  papan.append(svg('line', { x1: kiri, x2: W, y1: H - bawah, y2: H - bawah, stroke: '#1f1d1a', 'stroke-width': 1.5 }));
}

function gambarLegenda() {
  const ul = $('#legenda');
  ul.replaceChildren();
  for (const [id, label] of Object.entries(sumber)) {
    const li = el('li');
    const i = el('i');
    i.style.background = warna[id];
    li.append(i, label);
    ul.append(li);
  }
}

// ----------------------------------------------------------------- grafik
function gambarGrafik(rapat) {
  const g = $('#grafik');
  const W = 420, H = 170, kiri = 34, bawah = 20;
  g.setAttribute('viewBox', `0 0 ${W} ${H}`);
  g.replaceChildren();
  const data = [...rapat].reverse();
  if (data.length < 1) {
    g.append(svg('text', { x: kiri, y: H / 2 }, 'Grafik muncul setelah rapat pertama.'));
    return;
  }
  const nilai = data.map((r) => r.biayaPerJalan);
  const maks = Math.max(...nilai) * 1.1 || 1;
  const sx = (i) => kiri + (data.length === 1 ? 0 : (i / (data.length - 1)) * (W - kiri - 8));
  const sy = (v) => H - bawah - (v / maks) * (H - bawah - 10);
  g.append(svg('line', { x1: kiri, x2: W, y1: H - bawah, y2: H - bawah, stroke: '#1f1d1a', 'stroke-width': 1.5 }));
  for (const v of [maks / 2, maks]) {
    g.append(svg('line', { x1: kiri, x2: W, y1: sy(v), y2: sy(v), stroke: '#c9c2b2', 'stroke-width': 1 }));
    g.append(svg('text', { x: 0, y: sy(v) + 3 }, v.toFixed(1)));
  }
  g.append(svg('polyline', { points: data.map((r, i) => `${sx(i)},${sy(r.biayaPerJalan)}`).join(' '), fill: 'none', stroke: '#c2410c', 'stroke-width': 2 }));
  data.forEach((r, i) => {
    const c = svg('circle', { cx: sx(i), cy: sy(r.biayaPerJalan), r: 2.5, fill: '#c2410c' });
    c.append(svg('title', {}, `Rapat ke-${r.ke}: ${r.biayaPerJalan} per jalan, ${r.ubah.length} pindah, puncak ${r.puncak}`));
    g.append(c);
  });
  g.append(svg('text', { x: kiri, y: H - 5 }, `rapat ${data[0].ke}`));
  g.append(svg('text', { x: W, y: H - 5, 'text-anchor': 'end' }, `rapat ${data.at(-1).ke}`));
}

function gambarPindah(rapat) {
  const ol = $('#pindah');
  ol.replaceChildren();
  const r = rapat[0];
  if (!r) { ol.append(el('li', { class: 'kosong' }, 'Belum ada rapat.')); return; }
  const nama = (id, simpanan) => simpanan ?? tugasSemua.find((t) => t.id === id)?.nama ?? 'tugas yang sudah dihapus';
  if (!r.ubah.length) { ol.append(el('li', { class: 'kosong' }, `Rapat ke-${r.ke}: tidak ada tugas yang pindah.`)); return; }
  for (const u of r.ubah.slice(0, 10)) {
    const alasan = u.contoh ? `ikut ${nama(u.contoh, u.namaContoh)}` : 'coba menit baru';
    ol.append(el('li', {}, `${nama(u.tugas, u.nama)}: :${String(u.dari).padStart(2, '0')} → :${String(u.ke).padStart(2, '0')}, ${alasan}`));
  }
  if (r.ubah.length > 10) ol.append(el('li', { class: 'kosong' }, `dan ${r.ubah.length - 10} lainnya`));
}

// ------------------------------------------------------------------ tabel
// Baris diperbarui di tempat (bukan digambar ulang) supaya tombol Kunci/Hapus
// tidak diganti di tengah klik saat data segar tiap detik.
const baris = new Map();

function setTeks(td, v) {
  const s = String(v);
  if (td.textContent !== s) td.textContent = s;
}

function barisBaru(t) {
  const tr = el('tr');
  const sel = Array.from({ length: 9 }, (_, i) => el('td', i >= 3 ? { class: 'mono' } : {}));
  tr.append(...sel);
  tr.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-aksi]');
    if (!b) return;
    const data = baris.get(tr.dataset.id)?.t;
    if (!data) return;
    if (b.dataset.aksi === 'kunci') {
      aksiTugas(() => api.ubahTugas(data.id, { kunci: !data.kunci }), data.kunci ? 'Kunci dibuka.' : 'Menit tugas dikunci.');
    } else {
      aksiTugas(() => api.hapusTugas(data.id), 'Tugas dihapus.');
    }
  });
  tr.dataset.id = t.id;
  return { tr, sel, kunciSumber: '', kunciAksi: '' };
}

function gambarTabel() {
  const tbody = $('#tabel tbody');
  const ku = api.subakKu();
  const ada = new Set();
  let sebelum = null;
  for (const t of tugasSemua) {
    ada.add(t.id);
    let b = baris.get(t.id);
    if (!b) { b = barisBaru(t); baris.set(t.id, b); }
    b.t = t;
    const milik = Boolean(ku && t.subak === ku.id);
    b.tr.classList.toggle('milikku', milik);
    const [cNama, cSubak, cSumber, cTiap, cCron, cBerat, cPindah, cBiaya, cAksi] = b.sel;
    setTeks(cNama, t.nama + (t.kunci ? ' (terkunci)' : ''));
    setTeks(cSubak, t.namaSubak ?? '–');
    const ks = t.sumber.join(',');
    if (b.kunciSumber !== ks) {
      b.kunciSumber = ks;
      cSumber.replaceChildren();
      for (const s of t.sumber) {
        const bt = el('span', { class: 'bintik', title: sumber[s] });
        bt.style.background = warna[s];
        cSumber.append(bt);
      }
      cSumber.append(' ' + t.sumber.map((s) => sumber[s]).join(', '));
    }
    setTeks(cTiap, `${t.periode} mnt`);
    setTeks(cCron, t.jadwalCron);
    setTeks(cBerat, t.berat);
    setTeks(cPindah, t.jumlahPindah);
    setTeks(cBiaya, t.biayaRataJendelaIni ?? '–');
    const ka = milik ? (t.kunci ? 'buka' : 'kunci') : '';
    if (b.kunciAksi !== ka) {
      b.kunciAksi = ka;
      cAksi.replaceChildren();
      if (milik) {
        cAksi.append(
          el('button', { type: 'button', class: 'kecil', 'data-aksi': 'kunci' }, t.kunci ? 'Buka kunci' : 'Kunci'),
          ' ',
          el('button', { type: 'button', class: 'kecil', 'data-aksi': 'hapus' }, 'Hapus'),
        );
      }
    }
    // Pindahkan baris hanya bila urutannya berubah.
    const harusSetelah = sebelum ? sebelum.nextSibling : tbody.firstChild;
    if (harusSetelah !== b.tr) tbody.insertBefore(b.tr, harusSetelah);
    sebelum = b.tr;
  }
  for (const [id, b] of baris) {
    if (!ada.has(id)) { b.tr.remove(); baris.delete(id); }
  }
  const subak = new Set(tugasSemua.map((t) => t.subak)).size;
  setTeks($('#ringkas-tugas'), `${tugasSemua.length} tugas dari ${subak} subak. Biaya rata dihitung sejak rapat terakhir.`);
}

async function aksiTugas(fn, ok) {
  try { await fn(); pesan(ok); await segarkan(); } catch (e) { tangani(e); }
}

// -------------------------------------------------------------------- log
function tambahLog(e, diAtas = true) {
  if (sudahLog.has(e.id)) return;
  sudahLog.add(e.id);
  const li = el('li', e.jenis === 'rapat' ? { class: 'rapat' } : {});
  const hari = Math.floor(e.menit / 1440) + 1;
  li.append(el('time', {}, `H${hari} ${jamDari(e.menit)}`), e.pesan);
  const log = $('#log');
  if (diAtas) log.prepend(li); else log.append(li);
  while (log.children.length > 80) log.lastChild.remove();
}

// --------------------------------------------------------------- refresh
let sibuk = false;
async function segarkan() {
  if (sibuk) return;
  sibuk = true;
  try {
    const [dunia, tugas, rapat] = await Promise.all([api.dunia(), api.tugas(), api.rapat()]);
    tugasSemua = tugas;
    if (!Object.keys(sumber).length) {
      sumber = dunia.sumber;
      Object.keys(sumber).forEach((id, i) => { warna[id] = WARNA[i % WARNA.length]; });
      gambarLegenda();
      isiForm(dunia);
    }
    $('#hari').textContent = dunia.hari;
    $('#jam').textContent = dunia.jam;
    $('#rapat-ke').textContent = dunia.rapatKe ? `ke-${dunia.rapatKe}` : 'belum ada';
    $('#rapat-berikut').textContent = `H${Math.floor(dunia.rapatBerikut / 1440) + 1} ${jamDari(dunia.rapatBerikut)}`;
    $('#biaya-akhir').textContent = rapat[0] ? rapat[0].biayaPerJalan : '–';
    gambarPapan(dunia);
    gambarGrafik(rapat);
    gambarPindah(rapat);
    gambarTabel();
  } catch (e) {
    tangani(e);
  } finally {
    sibuk = false;
  }
}

function isiForm(dunia) {
  const box = $('#pilih-sumber');
  for (const [id, label] of Object.entries(dunia.sumber)) {
    const l = el('label');
    const c = el('input', { type: 'checkbox', name: 'sumber', value: id });
    l.append(c, label);
    box.append(l);
  }
  const sel = $('#pilih-periode');
  for (const p of dunia.periode) sel.append(el('option', p === 30 ? { value: p, selected: '' } : { value: p }, p));
}

function tampilkanSubak() {
  const ku = api.subakKu();
  $('#belum-subak').hidden = !!ku;
  $('#sudah-subak').hidden = !ku;
  if (ku) $('#nama-subak').textContent = ku.nama;
}

$('#form-subak').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const s = await api.daftarSubak(new FormData(ev.target).get('nama'));
    pesan(`${s.nama} terdaftar. Token disimpan di browser ini.`);
    tampilkanSubak();
    gambarTabel();
  } catch (e) { tangani(e); }
});

$('#form-tugas').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const data = {
    nama: f.get('nama'),
    sumber: f.getAll('sumber'),
    periode: Number(f.get('periode')),
    slot: Number(f.get('slot')),
    berat: Number(f.get('berat')),
    kunci: f.get('kunci') === 'on',
  };
  try {
    const t = await api.buatTugas(data);
    pesan(`Tugas ${t.nama} ditambah, jadwal ${t.jadwalCron}.`);
    ev.target.reset();
    await segarkan();
  } catch (e) { tangani(e); }
});

// ------------------------------------------------------------------- start
async function mulai() {
  api = await pilihApi();
  const mode = $('#mode');
  if (api.mode === 'demo') {
    mode.textContent = 'mode demo di browser';
    mode.classList.add('demo');
    mode.title = 'Server berjalan di tab ini. 1 detik nyata = 10 menit dunia.';
    $('#kendali').hidden = false;
    const tJeda = $('#tombol-jeda');
    const label = () => { tJeda.textContent = api.berjalan ? 'Jeda' : 'Lanjut'; };
    label();
    tJeda.onclick = () => { api.jedaAtauLanjut(); label(); };
    $('#tombol-jam').onclick = async () => { await api.majukan(60); segarkan(); };
    $('#tombol-hari').onclick = async () => { await api.majukan(1440); segarkan(); };
    $('#tombol-ulang').onclick = () => api.ulang();
    for (const e of await api.peristiwa()) tambahLog(e);
    setInterval(async () => { await api.detak(); segarkan(); }, 1000);
  } else {
    mode.textContent = `server ${api.base || location.host}`;
    setInterval(segarkan, 2000);
  }
  api.dengar((e) => tambahLog(e));
  tampilkanSubak();
  await segarkan();
}

mulai().catch(tangani);
