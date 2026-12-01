'use strict';
/* ===== Configuración ===== */
const SLOTS = [
  { id: 'antes',   label: 'ANTES',        req: true },
  { id: 'despues', label: 'DESPUÉS',      req: true },
  { id: 'corr1',   label: 'CORRECCIÓN 1', req: true },
  { id: 'corr2',   label: 'CORRECCIÓN 2', req: true },
  { id: 'adic1',   label: 'ADICIONAL 1',  req: true },
  { id: 'adic2',   label: 'ADICIONAL 2',  req: true },
  { id: 'adic3',   label: 'ADICIONAL 3',  req: false },
  { id: 'adic4',   label: 'ADICIONAL 4',  req: false },
];
const MAX_PX = 1280, JPG_Q = 0.8;
const NOVEDAD = ['04011105400', '04100205400', '01421612000']; // cable de cobre y varilla
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ===== IndexedDB ===== */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('campo-eersa-mapa', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('orders', { keyPath: 'orden' });
      d.createObjectStore('works', { keyPath: 'orden' });
      d.createObjectStore('photos', { keyPath: 'key' });
      d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const rq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbGet = (s, k) => rq(db.transaction(s).objectStore(s).get(k));
const dbAll = (s) => rq(db.transaction(s).objectStore(s).getAll());
const dbPut = (s, v, k) => rq(db.transaction(s, 'readwrite').objectStore(s).put(v, k));
const dbDel = (s, k) => rq(db.transaction(s, 'readwrite').objectStore(s).delete(k));
const dbPhotosOf = (orden) => rq(db.transaction('photos').objectStore('photos').getAll(IDBKeyRange.bound(orden + '|', orden + '|￿')));

/* ===== CSV ===== */
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function parseMateriales(s) {
  const out = [], re = /(\d+(?:[.,]\d+)?)\s*(UNIDAD|METRO)\s*\|\s*(.*?)\s*\|\s*(\d+)/gi; let m;
  while ((m = re.exec(s || ''))) {
    out.push({ code: m[4], desc: m[3].replace(/\s+/g, ' ').trim(), unit: m[2].toUpperCase() === 'METRO' ? 'm' : 'un', qty: parseFloat(m[1].replace(',', '.')) });
  }
  return out;
}
const esCambio = (o) => !!o.cambioMed;
const medNuevoTxt = (o) => o.nuevoMed || '(no consta en el CSV)';
function csvToOrders(text) {
  const rows = parseCSV(text); const h = rows[0].map((x) => x.trim());
  const ix = (n) => h.indexOf(n);
  const need = ['Orden', 'Medidor', 'Cuenta', 'Materiales'];
  const miss = need.filter((n) => ix(n) < 0);
  if (miss.length) throw new Error('Faltan columnas en el CSV: ' + miss.join(', '));
  const g = (r, n) => (ix(n) >= 0 ? (r[ix(n)] || '').trim() : '');
  const out = [];
  for (const r of rows.slice(1)) {
    const orden = g(r, 'Orden'); if (!orden) continue;
    out.push({
      orden, medidor: g(r, 'Medidor'), cuenta: g(r, 'Cuenta'), cliente: g(r, 'Nombre cliente'),
      fechaEj: g(r, 'Fecha de ejecucion'), mru: g(r, 'MRU'), tecnico: g(r, 'Nombre tecnico'),
      lat: parseFloat(g(r, 'Latitud orden').replace(',', '.')) || null, lon: parseFloat(g(r, 'Longitud orden').replace(',', '.')) || null,
      actividades: g(r, 'Actividades'), nuevoMed: g(r, 'Nuevo medidor'), cambioMed: /cambio\s+de\s+medidor/i.test(g(r, 'Actividades')), mats: parseMateriales(g(r, 'Materiales')),
    });
  }
  return out;
}

/* ===== Utilidades ===== */
const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const validMat = (v) => /^(ok|\d+([.,]\d+)?)$/i.test(String(v ?? '').trim());
const matOk = (code, v) => (NOVEDAD.includes(code) ? validMat(v) : /^ok$/i.test(String(v ?? '').trim()));
const slotLabel = (id) => (SLOTS.find((s) => s.id === id) || {}).label || id;
function modal(title, html, btns) {
  return new Promise((res) => {
    $('#mTitle').textContent = title; $('#mBody').innerHTML = html; const b = $('#mBtns'); b.innerHTML = '';
    btns.forEach(([txt, val, cls]) => { const x = document.createElement('button'); x.className = 'btn ' + (cls || ''); x.textContent = txt; x.onclick = () => { $('#modal').hidden = true; res(val); }; b.appendChild(x); });
    $('#modal').hidden = false;
  });
}
const aviso = (t, lines) => modal(t, Array.isArray(lines) ? '<ul>' + lines.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : esc(lines), [['Entendido', true, 'primary']]);
let busyT1, busyT2;
function busy(on, txt) {
  clearTimeout(busyT1); clearTimeout(busyT2);
  $('#busy').hidden = !on; $('#busyX').hidden = true; $('#busyTxt').textContent = txt || 'Procesando…';
  if (on) {
    busyT1 = setTimeout(() => { $('#busyX').hidden = false; }, 6000);   // a los 6 s aparece un botón para cerrar
    busyT2 = setTimeout(() => { busy(false); aviso('Tardó demasiado', 'El mensaje "Procesando" se cerró solo. Revisa si la foto quedó guardada en su recuadro; si no, vuelve a tomarla.'); }, 40000);
  }
}
$('#busyX').onclick = () => busy(false);
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 20000);
}

/* ===== GPS ===== */
let gps = null, gpsWatch = null, gpsErr = null; const gpsUse = new Set();
function updGps() {
  const c = $('#gpsChip'); c.hidden = false;
  const cg = $('#camGps'); if (cg) cg.textContent = gps ? 'GPS ±' + Math.round(gps.acc) + ' m' : (gpsErr === 1 ? 'GPS sin permiso' : 'Buscando GPS…');
  if (gpsErr === 1) { c.className = 'chip bad'; c.textContent = 'GPS sin permiso'; return; }
  if (!gps) { c.className = 'chip warn'; c.textContent = 'Buscando GPS…'; return; }
  c.className = 'chip ' + (gps.acc <= 25 ? 'ok' : 'warn'); c.textContent = 'GPS ±' + Math.round(gps.acc) + ' m';
}
function startGPS(who = 'orden') {
  gpsUse.add(who);
  if (!navigator.geolocation || gpsWatch != null) return; updGps();
  gpsWatch = navigator.geolocation.watchPosition(
    (p) => { gpsErr = null; gps = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, ts: Date.now() }; updGps(); if (typeof updMapMe === 'function') updMapMe(); },
    (e) => { gpsErr = e.code; updGps(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function stopGPS(who = 'orden') { gpsUse.delete(who); if (gpsUse.size) return; if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; gps = null; $('#gpsChip').hidden = true; }
function getFix() {
  return new Promise((res) => {
    let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    if (gps && Date.now() - gps.ts < 60000) return fin(gps);          // posición reciente: no esperar
    if (!navigator.geolocation) return fin(gps && Date.now() - gps.ts < 300000 ? gps : null);
    const viejo = () => fin(gps && Date.now() - gps.ts < 300000 ? gps : null);
    setTimeout(viejo, 6000);                                            // tope duro: nunca más de 6 s
    navigator.geolocation.getCurrentPosition(
      (p) => { gps = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, ts: Date.now() }; updGps(); fin(gps); },
      viejo, { enableHighAccuracy: true, timeout: 5000, maximumAge: 20000 });
  });
}
const fmtCoord = (f) => (f ? f.lat.toFixed(6) + ', ' + f.lon.toFixed(6) : 'SIN GPS');


/* ===== Coordenadas desde la foto de galería (EXIF) ===== */
function parseTiffGps(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le);
  if (u16(t + 2) !== 42) return null;
  const ifd0 = t + u32(t + 4); let gpsOff = null;
  for (let i = 0, n = u16(ifd0); i < n; i++) { const e = ifd0 + 2 + i * 12; if (u16(e) === 0x8825) gpsOff = t + u32(e + 8); }
  if (gpsOff == null) return null;
  const g = {};
  for (let i = 0, n = u16(gpsOff); i < n; i++) {
    const e = gpsOff + 2 + i * 12, tag = u16(e);
    if (tag === 1 || tag === 3) g[tag] = String.fromCharCode(v.getUint8(e + 8));
    if (tag === 2 || tag === 4) {
      const o = t + u32(e + 8); const r = (k) => u32(o + k * 8) / (u32(o + k * 8 + 4) || 1);
      g[tag] = r(0) + r(1) / 60 + r(2) / 3600;
    }
  }
  if (g[2] == null || g[4] == null) return null;
  const lat = g[1] === 'S' ? -g[2] : g[2], lon = g[3] === 'W' ? -g[4] : g[4];
  if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, acc: null, ts: Date.now() };
}
async function readExifGps(file) {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const m = v.getUint16(o), len = v.getUint16(o + 2);
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiffGps(v, o + 10);
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break;
      o += 2 + len;
    }
  } catch (_) { /* sin EXIF */ }
  return null;
}

/* ===== Imagen + marca de agua ===== */
async function loadBitmap(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch (e) {
    return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(blob); });
  }
}
async function stampPhoto(file, rotulo, o, fix) {
  const bmp = (file instanceof HTMLCanvasElement) ? file : await loadBitmap(file);
  const sw = bmp.width, sh = bmp.height, k = Math.min(1, MAX_PX / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, w, h);
  const lines = [rotulo, 'Número de orden: ' + o.orden, 'Número de medidor: ' + o.medidor, 'Coordenadas: ' + fmtCoord(fix) + (fix && fix.note ? ' (' + fix.note + ')' : '')];
  if (o.cuenta) lines.push('Cuenta contrato: ' + o.cuenta);
  const fs = Math.max(14, Math.round(Math.min(w, h) / 24)), pad = Math.round(fs * 0.5), lh = Math.round(fs * 1.3);
  const bh = lines.length * lh + pad * 2;
  x.fillStyle = 'rgba(0,0,0,0.62)'; x.fillRect(0, h - bh, w, bh);
  x.textBaseline = 'top';
  lines.forEach((t, i) => {
    x.font = (i === 0 ? 'bold ' : '') + fs + 'px sans-serif';
    x.fillStyle = i === 0 ? '#ffd54a' : '#ffffff';
    x.fillText(t, pad, h - bh + pad + i * lh, w - pad * 2);
  });
  if (bmp.close) bmp.close();
  const out = await new Promise((res) => c.toBlob(res, 'image/jpeg', JPG_Q));
  if (!out) throw new Error('El teléfono no pudo crear la imagen (poca memoria). Cierra otras apps e inténtalo de nuevo.');
  return out;
}
async function shrink(blob, maxW) {
  const bmp = await loadBitmap(blob); const k = Math.min(1, maxW / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7));
  return { data: new Uint8Array(await b.arrayBuffer()), w, h };
}

/* ===== Estado ===== */
let ORDERS = [], WORKS = {}, filtro = 'todas', cur = null; // cur = {o, w}
const orderMap = () => Object.fromEntries(ORDERS.map((o) => [o.orden, o]));
async function loadAll() {
  ORDERS = (await dbAll('orders')).sort((a, b) => Number(a.orden) - Number(b.orden)); WORKS = Object.fromEntries((await dbAll('works')).map((w) => [w.orden, w]));
}
const saveWork = (w) => { WORKS[w.orden] = w; return dbPut('works', w); };
function faltantes(o, w) {
  const m = [];
  if (!w.ejecutor || w.ejecutor === 'Nadie') m.push('Falta quién ejecutó la orden (el CSV no trae el nombre del técnico): elígelo arriba');
  SLOTS.filter((s) => s.req && !w.fotos[s.id]).forEach((s) => m.push('Falta la foto: ' + s.label));
  Object.entries(w.fotos).forEach(([id, f]) => { if (!f.ok) m.push('Foto sin coordenadas, vuelve a tomarla: ' + slotLabel(id)); });
  o.mats.forEach((x) => { if (!matOk(x.code, w.mats[x.code])) m.push((NOVEDAD.includes(x.code) ? 'Material sin llenar (número u OK): ' : 'Material sin confirmar (marcar OK): ') + x.desc.slice(0, 38)); });
  return m;
}

/* ===== Vista: lista ===== */
const estOf = (o) => (WORKS[o.orden] ? (WORKS[o.orden].estado === 'completa' ? 'ok' : 'curso') : 'pend');
const cuentas = () => { const c = { pend: 0, curso: 0, ok: 0 }; ORDERS.forEach((o) => c[estOf(o)]++); return c; };
function renderCsvBox() {
  const n = ORDERS.length, c = cuentas();
  $('#csvBox').innerHTML = n
    ? `<b>${n} órdenes cargadas.</b> <span class="muted">Atendidas ${c.ok} · En curso ${c.curso} · Pendientes ${c.pend}</span> <button class="btn small" id="btnCsv">Cargar otro CSV</button>`
    : `<b>Aún no hay órdenes.</b><p class="muted">Carga el CSV con las órdenes del día para empezar.</p><button class="btn primary" id="btnCsv">Cargar CSV</button>`;
  $('#btnCsv').onclick = () => $('#csvIn').click();
  $('#listBox').hidden = !n;
}
function renderChips() {
  const c = cuentas(); const t = { todas: `Todas (${c.pend + c.curso})`, pend: `Pendientes (${c.pend})`, curso: `En curso (${c.curso})`, ok: `Atendidas (${c.ok})` };
  document.querySelectorAll('.filters button').forEach((b) => { b.textContent = t[b.dataset.f]; });
}
function renderList() {
  const q = $('#q').value.trim().toLowerCase(); renderChips(); renderCsvBox();
  // "Todas" y "Pendientes" NO muestran las atendidas. Al buscar, se busca en todas para no repetir una orden ya hecha.
  const items = ORDERS.filter((o) => {
    const e = estOf(o);
    if (q) return (o.orden + ' ' + o.medidor + ' ' + o.cuenta).toLowerCase().includes(q);
    return filtro === 'todas' ? e !== 'ok' : e === filtro;
  });
  const lbl = { ok: 'Atendida', curso: 'En curso', pend: 'Pendiente' };
  $('#list').innerHTML = (q ? '<p class="muted small">Resultado de buscar en todas las órdenes (incluye atendidas).</p>' : '') + items.slice(0, 150).map((o) => {
    const e = estOf(o); const w = WORKS[o.orden];
    const extra = e === 'ok' && w?.fecha ? ' · ' + w.fecha.split('-').reverse().join('/') : '';
    return `<div class="item ${e === 'ok' ? 'atend' : ''}" data-o="${esc(o.orden)}"><div><b>${esCambio(o) ? '<span class="cmbRb">◆</span> ' : ''}Orden ${esc(o.orden)}</b><div class="muted">Medidor ${esCambio(o) ? 'antiguo ' + esc(o.medidor) + ' → nuevo ' + esc(medNuevoTxt(o)) : esc(o.medidor)}${extra}</div></div><span class="badge ${e}">${lbl[e]}</span></div>`;
  }).join('') + (items.length > 150 ? `<p class="muted">Mostrando 150 de ${items.length}. Usa el buscador.</p>` : '') + (items.length ? '' : '<p class="muted">Sin resultados.</p>');
  $('#list').querySelectorAll('.item').forEach((el) => (el.onclick = () => openOrder(el.dataset.o)));
}

/* ===== Vista: orden ===== */
async function openOrder(orden) {
  const o = orderMap()[orden]; if (!o) return;
  if (WORKS[orden]?.estado === 'completa') {
    const f = WORKS[orden].fecha ? ' el ' + WORKS[orden].fecha.split('-').reverse().join('/') : '';
    const r = await modal('Esta orden ya está atendida', 'La orden ' + esc(o.orden) + ' (medidor ' + esc(o.medidor) + ') se completó' + f + '. ¿Quieres abrirla para corregirla? Tendrás que volver a guardarla.', [['No', false], ['Sí, abrir', true, 'primary']]);
    if (!r) return;
  }
  let w = WORKS[orden] || { orden, estado: 'en_curso', ejecutor: o.tecnico || '', mats: {}, fotos: {}, fecha: null, descargada: false, abierta: Date.now() };
  if (o.tecnico) w.ejecutor = o.tecnico;
  // Reconciliar fotos guardadas por si hubo un cierre inesperado
  const ph = await dbPhotosOf(orden);
  ph.forEach((p) => { if (!w.fotos[p.slot]) w.fotos[p.slot] = { ts: p.ts, lat: p.lat, lon: p.lon, ok: p.ok }; });
  if (w.estado === 'completa') { w = { ...w, estado: 'en_curso' }; }
  await saveWork(w); await dbPut('kv', orden, 'activa');
  cur = { o, w };
  $('#viewHome').hidden = true; $('#viewOrden').hidden = false; window.scrollTo(0, 0);
  history.pushState({ orden: 1 }, '');
  stopGPS('mapa'); startGPS('orden'); renderOrder(); await renderPhotos();
}
function renderOrder() {
  const { o, w } = cur;
  $('#oNum').textContent = o.orden; $('#oMed').textContent = o.medidor;
  $('#oCambio').innerHTML = esCambio(o) ? `<span class="cmbTag">◆ CAMBIO DE MEDIDOR</span> Medidor antiguo: <b>${esc(o.medidor)}</b> · Medidor nuevo: <b>${esc(medNuevoTxt(o))}</b>` : ''; $('#oCambio').hidden = !esCambio(o);
  $('#oExtra').textContent = [o.cuenta && 'Cuenta contrato: ' + o.cuenta, o.cliente, o.actividades].filter(Boolean).join(' · ');
  $('#ejecutorTxt').textContent = o.tecnico || ''; $('#ejecutorTxt').hidden = !o.tecnico;
  $('#ejecutor').hidden = !!o.tecnico; if (!o.tecnico) $('#ejecutor').value = w.ejecutor && w.ejecutor !== 'Nadie' ? w.ejecutor : '';
  $('#mats tbody').innerHTML = o.mats.map((m) => {
    const v = w.mats[m.code] ?? '';
    const nov = NOVEDAD.includes(m.code);
    const ctl = nov
      ? `<div class="matIn"><input class="mat" data-c="${m.code}" inputmode="text" autocomplete="off" value="${esc(v)}" placeholder="# u OK"><button data-ok="${m.code}">OK</button></div>`
      : `<button class="okbtn ${/^ok$/i.test(v) ? 'on' : ''}" data-tog="${m.code}">${/^ok$/i.test(v) ? '✔ OK' : 'OK'}</button>`;
    return `<tr class="${nov ? 'nov' : ''}"><td>${esc(m.desc)}<div class="muted small">${esc(m.code)}</div></td><td class="q">${m.qty} ${m.unit}</td><td>${ctl}</td></tr>`;
  }).join('');
  $('#mats').querySelectorAll('input.mat').forEach((i) => (i.oninput = onMatInput));
  $('#mats').querySelectorAll('button[data-ok]').forEach((b) => (b.onclick = () => { const i = $(`input.mat[data-c="${b.dataset.ok}"]`); i.value = 'OK'; onMatInput({ target: i }); }));
  $('#mats').querySelectorAll('button[data-tog]').forEach((b) => (b.onclick = () => {
    const on = !/^ok$/i.test(cur.w.mats[b.dataset.tog] ?? ''); cur.w.mats[b.dataset.tog] = on ? 'OK' : '';
    b.classList.toggle('on', on); b.textContent = on ? '✔ OK' : 'OK'; saveWork(cur.w);
  }));
  $('#faltan').hidden = true;
}
let tMat;
function onMatInput(e) {
  const i = e.target, v = i.value.trim();
  i.classList.toggle('bad', v !== '' && !validMat(v));
  cur.w.mats[i.dataset.c] = v;
  clearTimeout(tMat); const wk = cur.w; tMat = setTimeout(() => saveWork(wk), 250);
}
async function renderPhotos() {
  const { o, w } = cur; const ph = Object.fromEntries((await dbPhotosOf(o.orden)).map((p) => [p.slot, p]));
  const n = SLOTS.filter((s) => s.req && w.fotos[s.id]).length;
  $('#fotoCount').textContent = `(${n}/6 obligatorias · ${Object.keys(w.fotos).length} en total)`;
  $('#grid').innerHTML = SLOTS.map((s) => {
    const p = ph[s.id];
    if (!p) return `<button class="tile ${s.req ? 'req' : 'opt'}" data-s="${s.id}">📷<br>${s.label}${s.req ? '' : '<br><small>(opcional)</small>'}</button>`;
    const url = URL.createObjectURL(p.blob);
    return `<button class="tile ${p.ok ? 'done' : 'nogps'}" data-s="${s.id}"><img src="${url}" onload="window.URL.revokeObjectURL(this.src)"><span class="tag ${p.ok ? '' : 'w'}">${s.label}${p.ok ? ' ✓' : ' · SIN GPS'}</span></button>`;
  }).join('');
  $('#grid').querySelectorAll('.tile').forEach((t) => (t.onclick = () => takePhoto(t.dataset.s)));
}
let pendingSlot = null, camStream = null, camSlot = null;
function takePhoto(slot) {
  if (cur.w.fotos[slot] && !confirm('Ya hay una foto en ' + slotLabel(slot) + '. ¿Reemplazarla?')) return;
  openCamera(slot);
}
function nativeCam(slot) { pendingSlot = slot; $('#cam').value = ''; $('#cam').click(); }
async function openCamera(slot) {
  camSlot = slot;
  if (!navigator.mediaDevices?.getUserMedia) return nativeCam(slot);
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
  } catch (e) {
    await aviso('Cámara integrada no disponible', 'No se pudo abrir la cámara dentro de la app (' + (e.name || e.message) + '). Se usará la cámara del teléfono.');
    return nativeCam(slot);
  }
  camStream.getVideoTracks().forEach((t) => (t.onended = () => closeCam()));
  const v = $('#camVideo'); v.srcObject = camStream; v.play().catch(() => {});
  $('#camLabel').textContent = slotLabel(slot) + ' · Orden ' + cur.o.orden; $('#camOv').hidden = false; updGps();
}
function closeCam() {
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null; $('#camVideo').srcObject = null; $('#camOv').hidden = true;
}
$('#camCancel').onclick = closeCam;
$('#camNative').onclick = () => { const s = camSlot; closeCam(); nativeCam(s); };
$('#camGal').onclick = () => { const s = camSlot; closeCam(); pendingSlot = s; $('#gal').value = ''; $('#gal').click(); };
let disparando = false;
$('#camShot').onclick = async () => {
  if (disparando) return;
  const v = $('#camVideo'); if (!v.videoWidth || !camSlot) return;
  disparando = true; $('#camShot').disabled = true;
  try {
    // Captura directa al tamaño final (una sola pasada, sin codificar dos veces)
    const k = Math.min(1, MAX_PX / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); const slot = camSlot;
    closeCam(); await procesarFoto(slot, c);
  } finally { disparando = false; $('#camShot').disabled = false; }
};
async function procesarFoto(slot, file, galeria) {
  if (!cur || !file) return; busy(true); let sinGps = false;
  try {
    let fix;
    if (galeria) {
      fix = await readExifGps(file);
      if (!fix) { const f = await getFix(); fix = f ? { lat: f.lat, lon: f.lon, acc: f.acc, ts: f.ts, note: 'ubicación actual' } : null; }
    } else fix = await getFix();
    const blob = await stampPhoto(file, slotLabel(slot) + (galeria ? ' · GALERÍA' : ''), cur.o, fix);
    const ts = Date.now();
    await dbPut('photos', { key: cur.o.orden + '|' + slot, orden: cur.o.orden, slot, blob, lat: fix?.lat ?? null, lon: fix?.lon ?? null, acc: fix?.acc ?? null, ts, ok: !!fix, origen: galeria ? (fix?.note ? 'galeria-ubicacion-actual' : 'galeria-exif') : 'camara' });
    cur.w.fotos[slot] = { ts, lat: fix?.lat ?? null, lon: fix?.lon ?? null, ok: !!fix };
    await saveWork(cur.w); await renderPhotos(); sinGps = !fix;
  } catch (err) { busy(false); await aviso('No se pudo guardar la foto', String(err.message || err)); return; }
  finally { busy(false); }
  if (sinGps) await aviso('Sin coordenadas', 'No se pudo obtener el GPS. La foto quedó marcada "SIN GPS". Actívalo y vuelve a tomarla antes de guardar la orden.');
}
$('#gal').addEventListener('change', async (e) => {
  const file = e.target.files[0]; const slot = pendingSlot; pendingSlot = null;
  if (file && slot) await procesarFoto(slot, file, true);
});
$('#cam').addEventListener('change', async (e) => {
  const file = e.target.files[0]; const slot = pendingSlot; pendingSlot = null;
  if (file && slot) await procesarFoto(slot, file);
});
$('#ejecutor').onchange = (e) => { cur.w.ejecutor = e.target.value; saveWork(cur.w); };
$('#allOk').onclick = () => { cur.o.mats.forEach((m) => { if (!matOk(m.code, cur.w.mats[m.code])) cur.w.mats[m.code] = 'OK'; }); saveWork(cur.w); renderOrder(); };

async function guardarOrden() {
  clearTimeout(tMat); const { o, w } = cur; const f = faltantes(o, w);
  if (f.length) {
    $('#faltan').hidden = false; $('#faltan').innerHTML = '<b>No se puede guardar. Falta:</b><ul>' + f.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    $('#faltan').scrollIntoView({ behavior: 'smooth', block: 'center' }); return false;
  }
  w.estado = 'completa'; w.fecha = w.fecha || hoy(); w.completada = Date.now(); w.descargada = false;
  await saveWork(w); await dbDel('kv', 'activa'); closeOrder(); return true;
}
function closeOrder() {
  cur = null; stopGPS('orden'); $('#viewOrden').hidden = true; $('#viewHome').hidden = false; renderList(); renderReporte(); renderMapPts(); if (tabActual === 'mapa') mostrarMapa(); window.scrollTo(0, 0);
}
$('#btnSave').onclick = guardarOrden;
$('#btnDiscard').onclick = async () => {
  const r = await modal('¿Descartar esta orden?', 'Se borrarán las fotos y los datos de la orden ' + esc(cur.o.orden) + '. No se puede deshacer.', [['Cancelar', false], ['Sí, descartar', true, 'danger']]);
  if (!r) return;
  const ph = await dbPhotosOf(cur.o.orden); for (const p of ph) await dbDel('photos', p.key);
  delete WORKS[cur.o.orden]; await dbDel('works', cur.o.orden); await dbDel('kv', 'activa'); closeOrder();
};
// El botón "atrás" del teléfono no deja salir de una orden sin guardarla
window.addEventListener('popstate', async () => {
  if (!cur) return; history.pushState({ orden: 1 }, '');
  if (!$('#camOv').hidden) { closeCam(); return; }
  const f = faltantes(cur.o, cur.w);
  await aviso('Termina la orden antes de salir', f.length ? f : ['La orden está completa: toca "Guardar orden".']);
});

/* ===== Reportes ===== */
function worksDe(fecha) { return Object.values(WORKS).filter((w) => w.estado === 'completa' && (!fecha || w.fecha === fecha)).sort((a, b) => (a.completada || 0) - (b.completada || 0)); }
async function renderReporte() {
  const f = $('#repFecha').value || hoy(); if (!$('#repFecha').value) $('#repFecha').value = f;
  const ws = worksDe(f); const todas = worksDe(null); const sin = todas.filter((w) => !w.descargada);
  const encurso = Object.values(WORKS).filter((w) => w.estado !== 'completa').length;
  $('#repResumen').innerHTML = `<p>${ws.length} orden(es) completada(s) en esta fecha.${encurso ? ' <b>' + encurso + ' en curso (no se incluyen).</b>' : ''}</p>`;
  $('#riesgo').innerHTML = sin.length ? `<div class="alertBox"><b>${sin.length} orden(es) completadas aún sin descargar.</b> Descarga el reporte al terminar la jornada.</div>` : '<p class="muted">Todo lo completado ya fue descargado.</p>';
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate(); const libre = (e.quota - e.usage) / 1048576;
      $('#storInfo').textContent = `Usado: ${(e.usage / 1048576).toFixed(0)} MB · Libre: ${libre.toFixed(0)} MB` + (libre < 300 ? ' ⚠ POCO ESPACIO: descarga y libera.' : '');
    }
  } catch (_) { /* nada */ }
}
function csvCell(v) { v = String(v ?? ''); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
async function buildDocx(ws, titulo) {
  const D = docx; const om = orderMap(); const children = [];
  const LN = { style: D.BorderStyle.SINGLE, size: 4, color: '000000' };
  const borders = { top: LN, bottom: LN, left: LN, right: LN, insideHorizontal: LN, insideVertical: LN };
  const HDR = 'D9E1F2', LBL = 'F2F2F2';
  const cell = (w, text, o = {}) => new D.TableCell({
    width: { size: w, type: D.WidthType.DXA }, columnSpan: o.span, verticalAlign: D.VerticalAlign.CENTER,
    margins: { left: 108, right: 108, top: 0, bottom: 0 },
    shading: o.fill ? { type: D.ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
    children: o.children || [new D.Paragraph({ alignment: o.center ? D.AlignmentType.CENTER : D.AlignmentType.LEFT, children: [new D.TextRun({ text: String(text ?? ''), size: o.sz || 18, bold: !!o.b })] })],
  });
  const row = (h, cells) => new D.TableRow({ height: { value: h, rule: D.HeightRule.EXACT }, cantSplit: true, children: cells });
  const table = (cols, rows) => new D.Table({ width: { size: cols.reduce((a, b) => a + b, 0), type: D.WidthType.DXA }, columnWidths: cols, layout: D.TableLayoutType.FIXED, alignment: D.AlignmentType.CENTER, borders, rows });
  const spacer = () => new D.Paragraph({ spacing: { after: 40 }, children: [] });
  const fmtF = (f) => (f ? f.split('-').reverse().join('/') : '');
  const cumple = (m, real) => { if (/^ok$/i.test(real)) return 'SÍ'; const n = parseFloat(String(real).replace(',', '.')); return Math.abs(n - m.qty) < 1e-9 ? 'SÍ' : 'NO'; };
  const COLS = [['Cable cobre (m)', ['04011105400', '04100205400']], ['Fulmi-nantes (u)', ['21071200501']], ['Clavos (u)', ['100']], ['Grapas (u)', ['21393610200']],
    ['Tubo EMT (m)', ['21370200200']], ['Varilla (u)', ['01421612000']], ['Conector (u)', ['21394010200']], ['Arandela (u)', ['21090200800']], ['Resanado cemento', []]];
  const usados = new Set(COLS.flatMap((c) => c[1]));
  const slotNames = Object.fromEntries(SLOTS.map((s, i) => [s.id, (i + 1) + '. ' + s.label]));

  const fotoRows = async (lista, pm) => {
    const rows = [];
    for (let i = 0; i < lista.length; i += 2) {
      const par = [lista[i], lista[i + 1]];
      rows.push(row(312, par.map((s) => cell(5272, s ? slotNames[s.id] : '', { fill: s ? HDR : undefined, b: true, sz: 16, center: true }))));
      const cs = [];
      for (const s of par) {
        if (!s || !pm[s.id]) { cs.push(cell(5272, s ? 'Sin foto' : '', { center: true, sz: 16 })); continue; }
        const im = await shrink(pm[s.id].blob, 900); let W = 336, H = Math.round((336 * im.h) / im.w); if (H > 184) { H = 184; W = Math.round((184 * im.w) / im.h); }
        cs.push(new D.TableCell({ width: { size: 5272, type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, margins: { left: 108, right: 108, top: 0, bottom: 0 },
          children: [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.ImageRun({ type: 'jpg', data: im.data, transformation: { width: W, height: H } })] })] }));
      }
      rows.push(row(2891, cs));
    }
    return rows;
  };

  let n = 0;
  for (const w of ws) {
    const o = om[w.orden]; if (!o) continue; n++;
    const ph = await dbPhotosOf(w.orden); const pm = Object.fromEntries(ph.map((p) => [p.slot, p]));
    const c1 = pm.antes?.ok ? pm.antes : ph.find((p) => p.ok);
    children.push(new D.Paragraph({ pageBreakBefore: n > 1, spacing: { after: 60 }, children: [
      new D.TextRun({ text: 'INFORME DE REVISIÓN DE PUESTA A TIERRA', bold: true, size: 26 }),
      new D.TextRun({ text: '    Contrato 13-DIL-26 · Hoja N° ' + n })] }));
    const act = o.actividades.replace(/,\s*/g, ', ');
    children.push(table([2041, 3231, 2041, 3231], [
      row(425, [cell(2041, 'FECHA DE REVISIÓN', { fill: HDR, b: true, sz: 16 }), cell(3231, fmtF(w.fecha)), cell(2041, 'ORDEN', { fill: HDR, b: true, sz: 16 }), cell(3231, o.orden)]),
      row(425, [cell(2041, 'MEDIDOR', { fill: HDR, b: true, sz: 16 }), cell(3231, o.medidor), cell(2041, 'COORDENADAS (lat, lon)', { fill: HDR, b: true, sz: 16 }), cell(3231, c1 ? c1.lat.toFixed(6) + ', ' + c1.lon.toFixed(6) : 'SIN GPS')]),
      ...(esCambio(o) ? [row(425, [cell(2041, 'MEDIDOR ANTIGUO (RETIRADO)', { fill: HDR, b: true, sz: 14 }), cell(3231, o.medidor), cell(2041, 'MEDIDOR NUEVO (INSTALADO)', { fill: HDR, b: true, sz: 14 }), cell(3231, medNuevoTxt(o))])] : []),
      row(425, [cell(2041, 'TÉCNICO / GRUPO', { fill: HDR, b: true, sz: 16 }), cell(3231, w.ejecutor), cell(2041, 'ACTIVIDAD', { fill: HDR, b: true, sz: 16 }), cell(3231, act, { sz: act.length > 34 ? 14 : 18 })]),
    ]));
    children.push(spacer());
    const byCol = COLS.map(([, codes]) => o.mats.find((m) => codes.includes(m.code)));
    children.push(table([1871, ...COLS.map(() => 964)], [
      row(482, [cell(1871, 'MATERIAL', { fill: HDR, b: true, sz: 16 }), ...COLS.map(([t]) => cell(964, t, { fill: HDR, b: true, sz: 14, center: true }))]),
      row(340, [cell(1871, 'Cantidad registrada', { fill: LBL, sz: 15 }), ...byCol.map((m) => cell(964, m ? m.qty : '—', { center: true }))]),
      row(340, [cell(1871, 'Cantidad verificada', { fill: LBL, sz: 15 }), ...byCol.map((m) => cell(964, m ? String(w.mats[m.code] ?? '').toUpperCase() : '', { center: true }))]),
      row(340, [cell(1871, '¿Cumple? (SÍ / NO)', { fill: LBL, sz: 15 }), ...byCol.map((m) => cell(964, m ? cumple(m, w.mats[m.code] ?? '') : '', { center: true, b: true }))]),
    ]));
    children.push(spacer());
    children.push(table([5272, 5272], await fotoRows(SLOTS.slice(0, 6), pm)));
    children.push(spacer());
    const otros = o.mats.filter((m) => !usados.has(m.code)).map((m) => `${m.desc}: ${m.qty} ${m.unit} — ${String(w.mats[m.code] ?? '').toUpperCase()}`);
    const obs = otros.length ? 'Otros materiales: ' + otros.join('; ') : '';
    children.push(table([5272, 5273], [
      row(312, [cell(10545, 'OBSERVACIONES', { fill: HDR, b: true, sz: 16, span: 2 })]),
      row(1134, [cell(10545, obs, { sz: 16, span: 2 })]),
      row(397, [cell(5272, 'Revisó: ______________________', { sz: 16 }), cell(5273, 'Resultado:   ☐ CUMPLE    ☐ REVISAR    ☐ NO CUMPLE', { sz: 16 })]),
    ]));
    const extra = SLOTS.slice(6).filter((s) => pm[s.id]);
    if (extra.length) {
      children.push(new D.Paragraph({ pageBreakBefore: true, spacing: { after: 60 }, children: [new D.TextRun({ text: `FOTOS ADICIONALES — Orden ${o.orden} · Medidor ${o.medidor}`, bold: true, size: 22 })] }));
      children.push(table([5272, 5272], await fotoRows(extra, pm)));
    }
  }
  const doc = new D.Document({
    title: 'Informe de revisión de puesta a tierra — ' + titulo,
    styles: { default: { document: { run: { font: 'Arial', size: 18 }, paragraph: { spacing: { after: 0 } } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 567, bottom: 567, left: 680, right: 680 } } }, children }],
  });
  return await D.Packer.toBlob(doc);
}
async function generar(modo, fecha) {
  const ws = worksDe(modo === 'todo' ? null : fecha);
  if (!ws.length) { await aviso('Nada que descargar', 'No hay órdenes completadas para esa selección.'); return; }
  busy(true);
  try {
    const om = orderMap(); const tag = modo === 'todo' ? 'RESPALDO_' + hoy() : fecha;
    const titulo = modo === 'todo' ? 'Respaldo de todas las fechas' : 'Fecha de trabajo: ' + fecha.split('-').reverse().join('/');
    const docBlob = await buildDocx(ws, titulo);
    if (modo === 'docx') { download(docBlob, `Reporte_${tag}.docx`); }
    else {
      const zip = new JSZip(); zip.file(`Reporte_${tag}.docx`, docBlob);
      let csv = '﻿orden,medidor,cuenta_contrato,fecha,ejecutado_por,latitud,longitud,fotos,materiales(codigo:csv>real),medidor_nuevo\n';
      for (const w of ws) {
        const o = om[w.orden]; if (!o) continue; const ph = await dbPhotosOf(w.orden); const c1 = ph.find((p) => p.ok);
        const dir = zip.folder(String(o.medidor));
        for (const s of SLOTS) { const p = ph.find((x) => x.slot === s.id); if (p) dir.file(`${String(SLOTS.indexOf(s) + 1).padStart(2, '0')}_${s.label.replace(/ /g, '_').replace('Ó', 'O').replace('É', 'E')}_orden${o.orden}.jpg`, p.blob); }
        csv += [o.orden, o.medidor, o.cuenta, w.fecha, w.ejecutor, c1?.lat ?? '', c1?.lon ?? '', ph.length, o.mats.map((m) => `${m.code}:${m.qty}>${w.mats[m.code] ?? ''}`).join(' | '), esCambio(o) ? medNuevoTxt(o) : ''].map(csvCell).join(',') + '\n';
      }
      zip.file(`datos_${tag}.csv`, csv);
      download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `Trabajos_${tag}.zip`);
    }
    if (modo !== 'docx') { for (const w of ws) { w.descargada = true; await saveWork(w); } }
  } catch (err) { busy(false); await aviso('Error al generar el reporte', String(err.message || err)); return; }
  busy(false); renderReporte();
}
$('#btnZip').onclick = () => generar('zip', $('#repFecha').value);
$('#btnDocx').onclick = () => generar('docx', $('#repFecha').value);
$('#btnBackup').onclick = () => generar('todo');
$('#repFecha').onchange = renderReporte;

/* ===== Mapa ===== */
let MAP = null, ptLayer = null, meMk = null, meCirc = null, roadsMajor = null, roadsMinor = null, roadsInfo = '';
const COL = { pend: '#c0392b', curso: '#e67e22', ok: '#1b8a3f' };
function decodeRoads(arr) {
  return (arr || []).map((w) => { let la = w[0], lo = w[1]; const pts = [[la / 1e5, lo / 1e5]]; for (let i = 2; i < w.length; i += 2) { la += w[i]; lo += w[i + 1]; pts.push([la / 1e5, lo / 1e5]); } return pts; });
}
async function cargarCalles() {
  try {
    const r = await fetch('calles.json'); if (!r.ok) throw new Error('sin archivo'); const d = await r.json();
    const rr = L.canvas({ pane: 'calles', padding: 0.2 });
    const mayor = decodeRoads(d.major), menor = decodeRoads(d.minor);
    roadsMajor = mayor.length ? L.polyline(mayor, { renderer: rr, color: '#8a9ba5', weight: 3, interactive: false, smoothFactor: 1.5, lineCap: 'round' }) : null;
    roadsMinor = menor.length ? L.polyline(menor, { renderer: rr, color: '#b9c5cb', weight: 1.6, interactive: false, smoothFactor: 2, lineCap: 'round' }) : null;
    roadsInfo = (mayor.length + menor.length) ? '' : 'Todavía no hay calles cargadas: el mapa muestra solo los puntos.';
    ajustarCalles();
  } catch (_) { roadsInfo = 'Todavía no hay calles cargadas: el mapa muestra solo los puntos.'; }
  const n = $('#mapNota'); if (n) n.textContent = roadsInfo;
}
function ajustarCalles() {
  if (!MAP) return; const z = MAP.getZoom();
  if (roadsMajor && !MAP.hasLayer(roadsMajor)) roadsMajor.addTo(MAP);
  if (roadsMinor) { if (z >= 14 && !MAP.hasLayer(roadsMinor)) roadsMinor.addTo(MAP); if (z < 14 && MAP.hasLayer(roadsMinor)) MAP.removeLayer(roadsMinor); }
}
if (typeof L !== 'undefined' && !L.Diamond) {
  L.Canvas.include({ _updateDiamond(layer) {
    if (!this._drawing || layer._empty()) return; const p = layer._point, r = layer._radius * 1.25, c = this._ctx;
    c.beginPath(); c.moveTo(p.x, p.y - r); c.lineTo(p.x + r, p.y); c.lineTo(p.x, p.y + r); c.lineTo(p.x - r, p.y); c.closePath(); this._fillStroke(c, layer);
  } });
  L.Diamond = L.CircleMarker.extend({ _updatePath() { this._renderer._updateDiamond(this); } });
}
function initMap() {
  if (MAP || typeof L === 'undefined') return;
  MAP = L.map('mapBox', { zoomControl: true, preferCanvas: true, zoomSnap: 0.5, minZoom: 10, maxZoom: 19, attributionControl: false });
  MAP.createPane('calles').style.zIndex = 350;
  L.control.attribution({ prefix: false }).addAttribution('Calles © colaboradores de OpenStreetMap').addTo(MAP);
  L.control.scale({ imperial: false }).addTo(MAP);
  MAP.setView([-1.67, -78.65], 13);
  ptLayer = L.layerGroup().addTo(MAP);
  MAP.on('zoomend', ajustarCalles);
  MAP.on('popupopen', (e) => { const b = e.popup.getElement().querySelector('.popBtn'); if (b) b.onclick = () => { MAP.closePopup(); openOrder(b.dataset.o); }; });
  cargarCalles();
}
function renderMapPts() {
  if (!MAP) return; ptLayer.clearLayers();
  const verOk = $('#mapAtend').checked; let sinCoord = 0, np = 0, nc = 0, ncm = 0;
  ORDERS.forEach((o) => {
    const e = estOf(o); if (e === 'ok' && !verOk) return;
    if (o.lat == null || o.lon == null) { if (e !== 'ok') sinCoord++; return; }
    if (e === 'pend') np++; if (e === 'curso') nc++;
    const cm = esCambio(o); if (cm && e !== 'ok') ncm++;
    const opts = { radius: 9, color: '#fff', weight: 2, fillColor: COL[e], fillOpacity: 0.95 };
    const m = cm && L.Diamond ? new L.Diamond([o.lat, o.lon], opts) : L.circleMarker([o.lat, o.lon], opts);
    m.bindPopup(`<div class="popT"><b>Orden ${esc(o.orden)}</b><br>${esCambio(o) ? '◆ Cambio de medidor<br>Antiguo ' + esc(o.medidor) + '<br>Nuevo ' + esc(medNuevoTxt(o)) : 'Medidor ' + esc(o.medidor)}${e === 'ok' ? '<br><i>Ya atendida</i>' : ''}<button class="popBtn" data-o="${esc(o.orden)}">Abrir orden</button></div>`, { closeButton: false, maxWidth: 230, autoPanPadding: [30, 30] });
    ptLayer.addLayer(m);
  });
  $('#mapInfo').innerHTML = `<span style="color:${COL.pend}">●</span> Pendientes ${np} &nbsp;<span style="color:${COL.curso}">●</span> En curso ${nc}` + (verOk ? ` &nbsp;<span style="color:${COL.ok}">●</span> Atendidas` : '') + (ncm ? ` &nbsp;◆ Rombo = cambio de medidor (${ncm} por hacer)` : '');
  const nota = [roadsInfo, sinCoord ? sinCoord + ' orden(es) sin coordenadas en el CSV no se pueden dibujar.' : ''].filter(Boolean).join(' ');
  $('#mapNota').textContent = nota;
}
function ajustarATodas() {
  if (!MAP) return; const pts = ORDERS.filter((o) => estOf(o) !== 'ok' && o.lat != null).map((o) => [o.lat, o.lon]);
  if (pts.length) MAP.fitBounds(pts, { padding: [24, 24], maxZoom: 16 });
}
let mapaCentrado = false;
function mostrarMapa() {
  initMap(); if (!MAP) { $('#mapNota').textContent = 'No se pudo cargar el mapa.'; return; }
  startGPS('mapa'); renderMapPts();
  setTimeout(() => { MAP.invalidateSize(); if (!mapaCentrado) { ajustarATodas(); mapaCentrado = true; } updMapMe(); }, 60);
}
function updMapMe() {
  if (!MAP || !gps) return; const ll = [gps.lat, gps.lon];
  if (!meMk) { meCirc = L.circle(ll, { radius: gps.acc || 20, color: '#1976d2', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(MAP); meMk = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1976d2', fillOpacity: 1, interactive: false }).addTo(MAP); }
  else { meMk.setLatLng(ll); meCirc.setLatLng(ll); meCirc.setRadius(gps.acc || 20); }
}
$('#mapMe').onclick = () => { if (!gps) return aviso('Buscando tu ubicación', 'Aún no hay GPS. Espera unos segundos al aire libre y vuelve a tocar.'); MAP.setView([gps.lat, gps.lon], Math.max(MAP.getZoom(), 17)); updMapMe(); };
$('#mapAll').onclick = () => { ajustarATodas(); };
$('#mapAtend').onchange = renderMapPts;

/* ===== Sin internet: revisión ===== */
const OFFLINE_FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'lib/jszip.min.js', 'lib/docx.js', 'lib/leaflet.js', 'lib/leaflet.css', 'calles.json'];
async function estadoOffline() {
  const r = { lineas: [], ok: false };
  const add = (ok, t) => r.lineas.push([ok, t]);
  const tiene = 'serviceWorker' in navigator;
  add(tiene, tiene ? 'Este navegador permite trabajar sin internet' : 'Este navegador NO permite trabajar sin internet (usa Chrome)');
  let reg = null, ctrl = false, faltan = OFFLINE_FILES.slice();
  if (tiene) { try { reg = await navigator.serviceWorker.getRegistration(); } catch (_) { } ctrl = !!navigator.serviceWorker.controller; }
  add(!!reg, reg ? 'El guardado sin internet está registrado' : 'El guardado sin internet NO está registrado');
  add(ctrl, ctrl ? 'La app abierta ahora está protegida para abrir sin internet' : 'La app abierta ahora NO está protegida: ciérrala por completo y ábrela de nuevo con internet');
  try {
    const hay = [];
    for (const f of OFFLINE_FILES) { if (await caches.match(f, { ignoreSearch: true })) hay.push(f); }
    faltan = OFFLINE_FILES.filter((f) => !hay.includes(f));
    add(!faltan.length, faltan.length ? 'Faltan archivos guardados: ' + faltan.join(', ') : 'Todos los archivos están guardados (' + OFFLINE_FILES.length + ')');
  } catch (e) { add(false, 'No se pudo revisar lo guardado (' + (e.name || e.message) + ')'); }
  const p = location.pathname; const barra = p.endsWith('/') || p.endsWith('.html');
  add(barra, barra ? 'La dirección es correcta' : 'La dirección no termina en "/" (' + p + '): ábrela desde el ícono instalado o agrega "/" al final');
  const ua = navigator.userAgent; const inapp = /\bwv\b|FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(ua); const mi = /MiuiBrowser|XiaoMi|Mi Browser/i.test(ua); const chrome = /Chrome\//.test(ua) && !/SamsungBrowser|OPR|EdgA|MiuiBrowser/.test(ua);
  add(chrome && !inapp && !mi, chrome && !inapp && !mi ? 'Navegador: Chrome' : 'Navegador no recomendado (' + (mi ? 'Mi Browser' : inapp ? 'navegador dentro de otra app' : 'otro') + '). Usa Chrome.');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  r.lineas.push([null, standalone ? 'Abierta como app instalada' : 'Abierta en una pestaña de Chrome (se recomienda instalarla)']);
  try { if (navigator.storage?.persisted) { const pe = await navigator.storage.persisted(); add(pe, pe ? 'Almacenamiento protegido contra limpiezas automáticas' : 'Almacenamiento NO protegido: el teléfono podría borrarlo. Instala la app y evita limpiadores'); } } catch (_) { }
  r.ok = tiene && !!reg && ctrl && !faltan.length;
  return r;
}
async function revisarChip() {
  const c = $('#offChip'); try { const r = await estadoOffline(); c.hidden = false; c.className = 'chip ' + (r.ok ? 'ok' : 'warn'); c.textContent = r.ok ? 'Sin internet: lista ✓' : 'Sin internet: NO lista'; } catch (_) { }
}
$('#btnDiag').onclick = async () => {
  const r = await estadoOffline();
  $('#diagOut').innerHTML = r.lineas.map(([ok, t]) => `<div class="diagL">${ok === null ? 'ℹ️' : ok ? '✅' : '❌'} ${esc(t)}</div>`).join('') + `<div class="diagV ${r.ok ? 'ok' : 'bad'}">${r.ok ? 'Lista para trabajar sin internet.' : 'Todavía NO está lista para trabajar sin internet.'}</div>`;
  revisarChip();
};

/* ===== Entrada (usuario supervisor) ===== */
// Aviso: es un candado de cortesía; la clave queda escrita en el código de la app y no es seguridad real.
const USUARIO = 'supervisor01', CLAVE = 'supervisor-01';
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const u = $('#lgU').value.trim().toLowerCase().replace(/\s+/g, ''), p = $('#lgP').value;
  if (u === USUARIO && p === CLAVE) { await dbPut('kv', { u: 'supervisor 01', ts: Date.now() }, 'auth'); $('#lgErr').hidden = true; $('#lgP').value = ''; $('#login').hidden = true; await recuperarOrden(); }
  else { $('#lgErr').hidden = false; $('#lgP').value = ''; }
};
$('#btnLogout').onclick = async () => { await dbDel('kv', 'auth'); $('#lgU').value = ''; $('#login').hidden = false; };
async function recuperarOrden() {
  const activa = await dbGet('kv', 'activa');
  if (activa && orderMap()[activa] && !cur) { await openOrder(activa); await aviso('Orden en curso recuperada', 'Se cerró la app con la orden ' + activa + ' sin guardar. Continúa donde la dejaste.'); }
}

/* ===== Navegación y arranque ===== */
let tabActual = 'ordenes';
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => {
  const t = b.dataset.tab; const antes = tabActual; tabActual = t;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $('#tabOrdenes').hidden = t !== 'ordenes'; $('#tabMapa').hidden = t !== 'mapa'; $('#tabReporte').hidden = t !== 'reporte';
  if (t === 'reporte') renderReporte();
  if (t === 'mapa') mostrarMapa(); else if (antes === 'mapa') stopGPS('mapa');
}));
document.querySelectorAll('.filters button').forEach((b) => (b.onclick = () => { filtro = b.dataset.f; document.querySelectorAll('.filters button').forEach((x) => x.classList.toggle('on', x === b)); renderList(); }));
$('#q').oninput = renderList;
$('#csvIn').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const nuevas = csvToOrders(await f.text()); if (!nuevas.length) throw new Error('El CSV no tiene órdenes.');
    for (const o of nuevas) await dbPut('orders', o);
    await loadAll(); renderCsvBox(); renderList(); await aviso('CSV cargado', `${nuevas.length} órdenes cargadas. Lo ya trabajado se conserva.`);
  } catch (err) { await aviso('No se pudo leer el CSV', String(err.message || err)); }
  e.target.value = '';
};
let deferredInstall;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('#btnInstall').hidden = false; });
$('#btnInstall').onclick = async () => { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; $('#btnInstall').hidden = true; } };

(async function init() {
  db = await openDB();
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch (_) { /* nada */ }
  await loadAll(); renderCsvBox(); renderList(); renderReporte();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(revisarChip, 800));
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    setTimeout(revisarChip, 2500); setTimeout(revisarChip, 9000);
  }
  const auth = await dbGet('kv', 'auth');
  if (!auth) { $('#login').hidden = false; return; }
  await recuperarOrden();
})();
