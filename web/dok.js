import { spesifikasiOpenApi } from '../core/openapi.js';
import { ATURAN_LAJU } from '../core/ratelimit.js';

const spek = spesifikasiOpenApi();
const el = (tag, attrs = {}, ...anak) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k === 'class' ? 'class' : k, v);
  for (const a of anak.flat()) if (a != null) n.append(a);
  return n;
};

const laju = document.getElementById('laju');
laju.append(el('tr', {}, el('th', {}, 'Aturan'), el('th', {}, 'Ledakan'), el('th', {}, 'Isi ulang')));
for (const [nama, r] of Object.entries(ATURAN_LAJU)) {
  const perJam = r.isiUlangPerDetik * 3600;
  laju.append(el('tr', {}, el('td', {}, el('code', {}, nama)), el('td', {}, String(r.kapasitas)),
    el('td', {}, perJam >= 3600 ? `${r.isiUlangPerDetik} per detik` : `${Math.round(perJam)} per jam`)));
}

function skema(ref) {
  if (!ref) return null;
  if (ref.$ref) return spek.components.schemas[ref.$ref.split('/').pop()];
  return ref;
}

const wadah = document.getElementById('jalur');
for (const [path, metode] of Object.entries(spek.paths)) {
  for (const [m, op] of Object.entries(metode)) {
    const badan = skema(op.requestBody?.content?.['application/json']?.schema);
    wadah.append(el('article', { class: 'op' },
      el('h3', {}, el('span', { class: `metode m-${m}` }, m.toUpperCase()), ' ', el('code', {}, path)),
      el('p', {}, op.summary),
      op.security ? el('p', { class: 'kecil' }, 'Butuh token subak.') : null,
      op.parameters ? el('p', { class: 'kecil' }, 'Parameter: ', op.parameters.map((p) => `${p.name} (${p.in})`).join(', ')) : null,
      badan ? el('details', {}, el('summary', {}, 'Skema badan permintaan'), el('pre', {}, JSON.stringify(badan, null, 2))) : null,
      el('ul', { class: 'jawab' }, Object.entries(op.responses).map(([kode, r]) => el('li', {}, el('code', {}, kode), ' ', r.description))),
    ));
  }
}
