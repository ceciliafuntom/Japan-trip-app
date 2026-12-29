const $ = s => document.querySelector(s);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
// DOM builder: children become text nodes, so nothing typed or downloaded is ever parsed as HTML.
function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat(Infinity).filter(k => k !== null && k !== false && k !== undefined));
  return el;
}
const link = (text, href, cls) => h('a', { href, target: '_blank', rel: 'noopener', className: cls || '' }, text);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const allCities = [...Object.keys(CITIES), ...Object.keys(OTHER_CITIES)];
const cityAt = c => CITIES[c]?.at || OTHER_CITIES[c];

// ---------- data + live sharing (Firebase Realtime Database over REST) ----------
const DB = CONFIG.databaseURL.replace(/\/+$/, '');
const tripFrom = text => (String(text).match(/[?&]t=([A-Za-z0-9_-]{20,64})/) || [])[1];
const tripId = DB ? tripFrom(location.search) || store.get('tripId', '') : '';
if (tripId) {
  store.set('tripId', tripId);
  // Keep the id in the address so "Add to Home Screen" and copy-link carry it.
  if (!tripFrom(location.search)) history.replaceState(null, '', `?t=${tripId}${location.hash}`);
}
const slot = tripId || 'local';
localStorage.removeItem('token'); localStorage.removeItem('gkey'); // left over from earlier versions

// Rows typed before this version were saved as arrays; carry them over once.
if (!store.get('server:local') && store.get('trip')) {
  const old = store.get('trip'), tree = { rows: {}, saved: {} };
  const keyed = list => Object.fromEntries((list || []).map(i => [uid(), { name: i.name, url: i.url }]));
  (old.rows || []).forEach((r, pos) => { tree.rows[r.id || uid()] = { pos, date: r.date, city: r.city, places: keyed(r.places), foods: keyed(r.foods) }; });
  tree.saved = keyed(old.saved);
  store.set('server:local', tree);
}

let server = store.get('server:' + slot) || {};   // last state known to be on the server (or the whole trip when local)
let pending = store.get('pending:' + slot, []);   // edits not yet accepted by the server
const current = () => pending.reduce(applyPatch, structuredClone(server));
// ov = the Openverse app registration, shared with everyone on the trip.
const snapshot = () => { const tree = current(), ov = tree.ov; return { ...toData(tree, allCities), ov: typeof ov?.id === 'string' && typeof ov?.secret === 'string' ? ov : null }; };
let data = snapshot();
const persist = () => { store.set('server:' + slot, server); store.set('pending:' + slot, pending); };

let status = '', stale = false;
const setStatus = s => { if (s !== status) { status = s; redraw(); } };
// Re-rendering would close an open date picker or dropdown, so wait until it loses focus.
function redraw() {
  stale = dragging || !!document.activeElement?.matches('#view input:not([type=checkbox]), #view select');
  if (!stale) render();
}
document.addEventListener('focusout', () => setTimeout(() => stale && redraw()));

function refresh() {
  const next = snapshot();
  if (JSON.stringify(next) === JSON.stringify(data)) return;
  data = next; redraw(); fillWeatherCities();
}

function save(patch) {
  if (tripId) pending.push(patch); else applyPatch(server, patch);
  persist(); refresh(); flush();
}

const endpoint = () => `${DB}/trips/${tripId}.json`;
let flushing = false, retry;
async function flush() {
  if (!tripId || flushing) return;
  flushing = true; clearTimeout(retry);
  try {
    while (pending.length) {
      const r = await fetch(endpoint(), { method: 'PATCH', body: JSON.stringify(pending[0]) });
      if (!r.ok) throw new Error(r.status);
      applyPatch(server, pending.shift()); persist();
    }
    setStatus('Đã lưu ✓');
  } catch (e) {
    setStatus(`Chưa lưu được (${e.message}), đang giữ trên máy và sẽ thử lại.`);
    retry = setTimeout(flush, 5000);
  } finally { flushing = false; }
}

let stream, lost;
function listen() {
  if (!tripId) return;
  stream?.close();
  stream = new EventSource(endpoint());
  const on = isPatch => e => {
    const { path, data: value } = JSON.parse(e.data);
    if (!isPatch && path === '/') server = value || {};
    else applyPatch(server, isPatch ? Object.fromEntries(Object.entries(value).map(([k, v]) => [`${path}/${k}`, v])) : { [path]: value });
    persist(); refresh();
  };
  stream.addEventListener('put', on(false));
  stream.addEventListener('patch', on(true));
  stream.addEventListener('cancel', () => setStatus('Database từ chối đọc. Kiểm tra lại Rules.'));
  stream.onopen = () => { clearTimeout(lost); lost = 0; if (status.startsWith('Mất kết nối')) setStatus(''); flush(); };
  stream.onerror = () => { lost ||= setTimeout(() => setStatus('Mất kết nối, đang nối lại…'), 4000); };
}

function createSharedTrip() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => (b % 36).toString(36)).join('');
  const patch = {};
  for (const key of ['rows', 'saved', 'checklist']) for (const [k, v] of Object.entries(server[key] || {})) patch[`${key}/${k}`] = v;
  if (server.ov) patch.ov = server.ov;
  store.set('pending:' + id, Object.keys(patch).length ? [patch] : []);
  store.set('tripId', id);
  location.assign('?t=' + id);
}

// ---------- dialog ----------
function ask(title, fields, onOk, extra = []) {
  const form = $('#form');
  const inputs = fields.map(f => f.options
    ? Object.assign(h('select', { id: 'f_' + f.name, name: f.name }, f.options.map(([value, text]) => h('option', { value }, text))), { value: f.value || '' })
    : h('input', { id: 'f_' + f.name, name: f.name, placeholder: f.placeholder || '', required: !!f.required, value: f.value || '', type: f.type || 'text', autocomplete: 'off' }));
  form.replaceChildren(h('h3', {}, title), ...fields.flatMap((f, i) => [h('label', { htmlFor: 'f_' + f.name }, f.label), inputs[i]]), ...extra,
    h('div', { className: 'actions' },
      h('button', { type: 'button', onclick: () => $('#dlg').close() }, 'Đóng'),
      onOk && h('button', { type: 'submit', className: 'primary' }, 'OK')));
  form.onsubmit = () => onOk?.(Object.fromEntries(inputs.map(i => [i.name, i.value.trim()])));
  $('#dlg').showModal();
}
const linkFields = (label, placeholder) => [
  { name: 'name', label, placeholder: 'Nhập tên', required: true },
  { name: 'url', label: placeholder, placeholder: 'https://…' },
];

// ---------- tab 1: itinerary ----------
// The mark inside the dot keeps the states apart without relying on colour alone.
const STATUS = { todo: ['!', 'Chưa xong'], done: ['✓', 'Xong'], backup: ['?', 'Dự phòng'] };
const dot = status => h('i', { className: 'dot ' + status }, STATUS[status][0]);
const itemFields = (key, it = {}) => key === 'pending'
  ? [{ name: 'name', label: 'Việc còn chưa làm / còn thiếu', required: true, value: it.name }]
  : linkFields('Tên', 'Link Google Map').map(f => ({ ...f, value: it[f.name] }));
const itemValues = (key, v) => key === 'pending' ? { name: v.name } : { name: v.name, url: cleanUrl(v.url) };

const grip = label => h('button', { className: 'grip', ariaLabel: label, onpointerdown: startDrag }, '⠿');

// A dropdown inside an item or date cell. Blur first so the table redraws straight away.
const picker = (label, options, value, onPick, cls) => {
  const el = h('select', { className: cls || '', ariaLabel: label }, options.map(([v, text]) => h('option', { value: v }, text)));
  el.value = value;
  el.onchange = () => { el.blur(); onPick(el.value); };
  return el;
};

function itemView(row, key, it) {
  const path = `rows/${row.id}/${key}/${it.id}`;
  // Pending items may be checklist tasks, so changes go to every copy.
  const update = fields => save(key === 'pending' ? syncPatch(data, it.id, fields) : Object.fromEntries(Object.entries(fields).map(([k, v]) => [`${path}/${k}`, v])));
  const el = h('div', { className: 'item ' + it.status },
    h('button', { className: 'x del', ariaLabel: 'Xoá ' + it.name, onclick: () => confirm(`Xoá "${it.name}"?`) && save({ [path]: null }) }, '✕'),
    h('span', { className: 'name' }, key === 'pending' ? it.name : link(it.name, it.url || mapsSearch(`${it.name} ${row.city || 'Japan'}`))),
    it.status === 'todo' && picker('PIC của ' + it.name, ['', ...PICS].map(p => [p, p || 'PIC']), it.pic, pic => update({ pic }), 'pic'),
    h('div', { className: 'tools' }, grip('Kéo ' + it.name),
      h('button', { className: 'status', ariaLabel: `${it.name}: ${STATUS[it.status][1]}. Bấm để đổi trạng thái`,
        onclick: () => update({ status: STATUSES[(STATUSES.indexOf(it.status) + 1) % STATUSES.length] }) }, dot(it.status)),
      h('button', { className: 'x', ariaLabel: 'Sửa ' + it.name, onclick: () => ask('Sửa', itemFields(key, it), v => v.name && update(itemValues(key, v))) }, '✎')));
  el.dataset.id = it.id;
  return el;
}

// Shows weekday, day/month; an invisible date input on top opens the native picker.
function dateBox(row) {
  const text = h('div', {});
  const show = value => {
    const d = value && new Date(value + 'T00:00');
    text.replaceChildren(...(d ? [h('b', { className: 'weekday' }, d.getDay() ? `Thứ ${d.getDay() + 1}` : 'Chủ nhật'), h('span', {}, `${d.getDate()}/${d.getMonth() + 1}`)] : [h('span', {}, 'Chọn ngày')]));
  };
  const input = h('input', { type: 'date', value: row.date, ariaLabel: 'Ngày' });
  input.onclick = () => { try { input.showPicker(); } catch { /* the browser opens it itself */ } };
  input.onchange = () => { show(input.value); save({ [`rows/${row.id}/date`]: input.value }); };
  show(row.date);
  return h('div', { className: 'date' }, text, input);
}

function cell(row, key, label) {
  const list = h('div', { className: 'list' }, row[key].map(it => itemView(row, key, it)));
  Object.assign(list.dataset, { row: row.id, key });
  return h('td', {}, list,
    h('button', { className: 'add', ariaLabel: 'Thêm ' + label, onclick: () => ask('Thêm ' + label, itemFields(key), v =>
      v.name && save({ [`rows/${row.id}/${key}/${uid()}`]: { ...itemValues(key, v), pos: Date.now() } })) }, '+'));
}

// ---------- drag and drop (pointer events: native HTML drag doesn't work with touch on iPhone) ----------
let dragging = false;
function startDrag(e) {
  e.preventDefault();
  const el = e.currentTarget.closest('.item, tr'), isRow = el.tagName === 'TR', from = el.parentElement;
  dragging = true;
  el.classList.add('dragging');
  const move = ev => {
    if (ev.clientY < 230) scrollBy(0, -12); else if (ev.clientY > innerHeight - 110) scrollBy(0, 12);
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    let zone = from, over;
    if (isRow) over = hit?.closest('tbody tr');
    else {
      zone = hit?.closest('td')?.querySelector('.list');
      // places and foods can swap items; pending only moves among pending lists
      if (!zone || (zone.dataset.key === 'pending') !== (from.dataset.key === 'pending')) return;
      over = hit.closest('.item');
    }
    if (over === el) return;
    if (!over) { if (!isRow && el.parentElement !== zone) zone.append(el); return; }
    const box = over.getBoundingClientRect();
    over.parentElement.insertBefore(el, ev.clientY < box.top + box.height / 2 ? over : over.nextSibling);
  };
  const end = ev => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    dragging = false;
    if (ev.type === 'pointerup') drop(el, from);
    render(); // redraw from data, which also undoes a cancelled drag
  };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}

function drop(el, from) {
  const to = el.parentElement, ids = [...to.children].map(c => c.dataset.id), patch = {};
  if (el.tagName === 'TR') {
    ids.forEach((id, i) => { patch[`rows/${id}/pos`] = i; });
  } else {
    const base = list => `rows/${list.dataset.row}/${list.dataset.key}`;
    ids.forEach((id, i) => { patch[`${base(to)}/${id}/pos`] = i; });
    if (to !== from) { // moved to another cell: delete there, write here
      const source = data.rows.find(r => r.id === from.dataset.row)?.[from.dataset.key].find(x => x.id === el.dataset.id);
      if (!source) return; // someone deleted it while we were dragging
      const { id, ...value } = source, pos = ids.indexOf(id);
      delete patch[`${base(to)}/${id}/pos`];
      patch[`${base(to)}/${id}`] = { ...value, pos };
      patch[`${base(from)}/${id}`] = null;
    }
  }
  save(patch);
}

function planView() {
  const head = h('div', { className: 'head plan' }, h('h2', {}, 'Lịch trình'),
    h('button', { onclick: () => save({ [`rows/${uid()}`]: { pos: Date.now(), date: '', city: data.rows.at(-1)?.city || 'Tokyo' } }) }, '+ Ngày'),
    h('button', { className: 'primary', onclick: () => save(Object.fromEntries(sortByDate(data.rows).map((r, i) => [`rows/${r.id}/pos`, i]))) }, '↕ Sắp xếp'),
    h('div', { className: 'legend' }, STATUSES.map(k => h('span', { className: k }, dot(k), STATUS[k][1]))));
  const rows = data.rows.map(row => {
    const tr = h('tr', {},
      h('td', { className: 'when' },
        h('button', { className: 'x del', ariaLabel: 'Xoá ngày', onclick: () => confirm('Xoá cả ngày này?') && save({ [`rows/${row.id}`]: null }) }, '✕'),
        dateBox(row),
        picker('Thành phố', ['', ...allCities].map(c => [c, c || '—']), row.city, v => save({ [`rows/${row.id}/city`]: v }), 'city'),
        grip('Kéo cả ngày')),
      cell(row, 'places', 'địa điểm'), cell(row, 'foods', 'quán ăn'), cell(row, 'pending', 'việc còn thiếu'));
    tr.dataset.id = row.id;
    return tr;
  });
  return [head,
    h('table', {}, h('thead', {}, h('tr', {}, ['Ngày', 'Địa điểm', 'Ăn uống', 'Pending'].map(t => h('th', {}, t)))), h('tbody', {}, rows)),
    !rows.length && h('p', { className: 'empty' }, 'Bấm “+ Ngày” để bắt đầu.')];
}

// ---------- tab 2: checklist ----------
const checkState = { node: 'todo' };
const picked = new Set(); // ticked tasks, kept across redraws
const draft = { todo: '', done: '' };
const dayLabel = r => `${fmtDate(r.date)}${r.city ? ' · ' + r.city : ''}`;

// Copies the ticked tasks into one day's Pending column. Same id, so a task is never added twice to a day.
function pickDay() {
  const tasks = data.checklist.filter(t => t.status !== 'done' && picked.has(t.id));
  if (!tasks.length) return;
  const addTo = row => {
    const patch = {};
    tasks.filter(t => !row.pending.some(p => p.id === t.id))
      .forEach((t, i) => { patch[`rows/${row.id}/pending/${t.id}`] = { name: t.name, pic: t.pic, status: t.status, pos: Date.now() + i }; });
    picked.clear(); $('#dlg').close();
    save(patch); render();
    alert(`Đã đưa vào Pending ngày ${dayLabel(row)}.`);
  };
  ask(`Đưa ${tasks.length} việc vào ngày nào?`, [], null, [
    !data.rows.length && h('p', { className: 'mute' }, 'Chưa có ngày nào. Thêm ngày ở mục Lịch trình trước.'),
    h('div', { className: 'days' }, data.rows.map(r => h('button', { type: 'button', onclick: () => addTo(r) }, h('b', {}, dayLabel(r)),
      [['📍', r.places], ['🍜', r.foods], ['📌', r.pending]].filter(([, list]) => list.length).map(([icon, list]) => h('small', {}, `${icon} ${list.map(i => i.name).join(', ')}`)))))].filter(Boolean));
}

function checkView() {
  const node = checkState.node, other = node === 'todo' ? 'done' : 'todo';
  const tasks = data.checklist.filter(t => (t.status === 'done') === (node === 'done'));
  const count = done => data.checklist.filter(t => (t.status === 'done') === done).length;
  for (const id of picked) if (!data.checklist.some(t => t.id === id && t.status !== 'done')) picked.delete(id);

  const send = h('button', { className: 'primary send', onclick: pickDay });
  const label = () => { send.textContent = `📌 Đưa vào lịch trình (${picked.size})`; send.disabled = !picked.size; };
  label();

  const input = h('input', { id: 'newtask', value: draft[node], placeholder: 'Nhập task…', autocomplete: 'off', ariaLabel: 'Task mới', enterKeyHint: 'done' });
  input.oninput = () => { draft[node] = input.value; };
  const add = e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    draft[node] = ''; input.value = ''; input.blur(); // blur so the list redraws now
    save({ [`checklist/${uid()}`]: { name, status: node, pos: Date.now() } });
    $('#newtask')?.focus();
  };

  const list = tasks.map(t => {
    const update = fields => save(syncPatch(data, t.id, fields));
    const box = node === 'todo' && h('input', { type: 'checkbox', checked: picked.has(t.id), ariaLabel: 'Chọn ' + t.name });
    if (box) box.onchange = () => { box.checked ? picked.add(t.id) : picked.delete(t.id); label(); };
    const days = data.rows.filter(r => r.pending.some(p => p.id === t.id)).map(dayLabel);
    return h('div', { className: 'task ' + node },
      box,
      h('div', { className: 'name' }, t.name, t.status === 'backup' && h('small', {}, '🔄 Dự phòng'), days.length > 0 && h('small', {}, '📌 ' + days.join(', '))),
      t.status === 'todo' && picker('PIC của ' + t.name, ['', ...PICS].map(p => [p, p || 'PIC']), t.pic, pic => update({ pic }), 'pic'),
      h('button', { onclick: () => update({ status: other }) }, node === 'todo' ? '✓ Xong' : '↩︎ Chưa'),
      h('button', { className: 'x', ariaLabel: 'Sửa ' + t.name, onclick: () => ask('Sửa task', [{ name: 'name', label: 'Task', required: true, value: t.name }], v => v.name && update({ name: v.name })) }, '✎'),
      h('button', { className: 'x del', ariaLabel: 'Xoá ' + t.name, onclick: () => confirm(`Xoá "${t.name}"?${days.length ? ' Task cũng sẽ mất khỏi Pending ngày ' + days.join(', ') + '.' : ''}`) && update(null) }, '✕'));
  });

  return [
    h('div', { className: 'head check' }, h('h2', {}, 'Checklist'), node === 'todo' && send,
      chipRow(checkState, 'node', [['todo', `Chưa xong (${count(false)})`], ['done', `Xong (${count(true)})`]])),
    h('form', { className: 'newtask', onsubmit: add }, input, h('button', { type: 'submit' }, '+ Thêm')),
    list,
    !tasks.length && h('p', { className: 'empty' }, node === 'todo' ? 'Không còn việc nào chưa xong.' : 'Chưa có việc nào xong.'),
  ];
}

// ---------- photos: 3 real Flickr photos per place, found through Openverse (free, no key) ----------
const getJson = async (url, opts) => { const r = await fetch(url, opts); if (!r.ok) throw new Error(r.status); return r.json(); };
const OV = 'https://api.openverse.org/v1/';

// The email goes only to Openverse; we keep just the id and secret it returns.
async function registerOpenverse(email) {
  const app = await getJson(OV + 'auth_tokens/register/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'japan-trip-' + uid(), description: 'Personal Japan trip planner that shows Creative Commons photos of places.', email }) });
  save({ ov: { id: app.client_id, secret: app.client_secret } });
}
async function authHeader() {
  if (!data.ov) return {};
  let t = store.get('ovToken');
  if (t?.id !== data.ov.id || Date.now() > t.until) {
    const r = await getJson(OV + 'auth_tokens/token/', { method: 'POST',
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: data.ov.id, client_secret: data.ov.secret }) });
    t = { id: data.ov.id, token: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000 };
    store.set('ovToken', t);
  }
  return { Authorization: 'Bearer ' + t.token };
}

async function searchFlickr(query) {
  const headers = await authHeader().catch(() => ({})); // bad registration: still try without it
  const { results = [] } = await getJson(OV + 'images/?' + new URLSearchParams({ q: query, source: 'flickr', page_size: 3 }), { headers })
    .catch(e => { if (e.message === '401') localStorage.removeItem('ovToken'); throw e; });
  return results.map(x => ({ src: cleanUrl(x.url).replace(/_b\.jpg$/, '_n.jpg'), page: cleanUrl(x.foreign_landing_url), // _n = Flickr's 320px size
    by: `© ${x.creator || 'Flickr'}${x.license ? ' · CC ' + String(x.license).toUpperCase() : ''}` })).filter(x => x.src);
}
// Without a registration Openverse allows only 10 searches a day per network, so search on tap and keep results for good.
const saved = query => store.get('flickr:' + query);
async function photosFor(query) {
  const hit = saved(query);
  if (hit) return hit;
  const items = await searchFlickr(query);
  try { store.set('flickr:' + query, items); } catch { /* storage full: just not cached */ }
  return items;
}
const seen = new IntersectionObserver(entries => entries.filter(e => e.isIntersecting).forEach(e => { seen.unobserve(e.target); e.target.load(); }), { rootMargin: '150px' });
function lazy(fill, now) {
  const box = h('div', {});
  const load = async () => {
    box.replaceChildren(h('span', { className: 'mute' }, 'Đang tìm…'));
    try { box.replaceChildren(...[await fill()].flat(Infinity).filter(Boolean)); }
    catch (e) {
      const why = e.message !== '429' ? 'Không tải được ảnh' : data.ov ? 'Hết lượt tìm ảnh (mới đăng ký thì bấm link xác nhận trong email)' : 'Hết 10 lượt tìm ảnh hôm nay, đăng ký thêm lượt ở ⚙︎';
      box.replaceChildren(h('button', { className: 'add', onclick: load }, `${why}. Thử lại`));
    }
  };
  // Registered: load as the card scrolls into view. Unregistered has only 10 a day, so wait for a tap.
  if (now) load();
  else if (data.ov) { box.load = load; seen.observe(box); }
  else box.append(h('button', { className: 'add', onclick: load }, '📷 Xem 3 ảnh'));
  return box;
}

const thumb = (src, by, href, alt, text) => h('a', { href, target: '_blank', rel: 'noopener', title: text || by },
  h('img', { src, alt, loading: 'lazy' }), text && h('span', {}, text), h('small', {}, by));
// Already searched: show at once.
const photoResults = (name, city) => {
  const query = `${name} ${city}`;
  return lazy(async () => {
    const list = await photosFor(query);
    return list.length ? h('div', { className: 'photos' }, list.map(x => thumb(x.src, x.by, x.page || x.src, `${name} (${x.by})`)))
      : h('span', { className: 'mute' }, 'Flickr chưa có ảnh nơi này. Bấm Google Map để xem.');
  }, saved(query));
};

const chipRow = (state, key, options) => h('div', { className: 'chips' }, options.map(([value, text]) =>
  h('button', { ariaPressed: String(state[key] === value), onclick: () => { state[key] = value; render(); } }, text)));
const allOf = list => [['', 'Tất cả'], ...list.map(x => [x, x])];

// ---------- tab 2: places ----------
const fmtDate = d => d ? new Date(d + 'T00:00').toLocaleDateString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric' }) : 'Chưa chọn ngày';
const section = (title, ...body) => h('section', {}, h('div', { className: 'head' }, h('h2', {}, title)), ...body);
const card = (title, note, ...links) => h('div', { className: 'card' }, h('h3', {}, title), note && h('p', { className: 'mute' }, note), h('div', { className: 'links' }, links));
const myCities = () => [...new Set(data.rows.map(r => r.city).filter(Boolean))];
const FOOD_WORDS = ['ramen', 'sushi', 'tonkatsu', 'gyukatsu', 'udon', 'soba', 'takoyaki', 'okonomiyaki', 'tempura', 'yakitori', 'sukiyaki', 'wagyu', 'matcha', 'mochi', 'kushikatsu', 'bo kobe', 'hai san', 'lau', 'luon'];
const placeFilter = { sort: 'big', type: '', city: '' };
// Distance from the typed places of a city to an area, or null when unknown.
const distance = (points, area) => points.length && AREAS[area] ? Math.min(...points.map(p => km(p, AREAS[area]))) : null;
const kmText = d => d === null ? '' : ` · cách ~${d < 1 ? '<1' : Math.round(d)} km`;

function placesView() {
  if (!data.rows.length) return [h('p', { className: 'empty' }, 'Nhập lịch trình ở mục đầu tiên trước nhé.')];
  const cities = myCities();
  if (!cities.includes(placeFilter.city)) placeFilter.city = '';
  const food = placeFilter.type !== 'see', see = placeFilter.type !== 'food', near = placeFilter.sort === 'near';
  const chips = [chipRow(placeFilter, 'sort', [['big', 'Nổi tiếng trước'], ['near', 'Gần chỗ tao đi']]),
    chipRow(placeFilter, 'type', [['', 'Tất cả'], ['food', 'Ăn uống'], ['see', 'Tham quan']]),
    cities.length > 1 && chipRow(placeFilter, 'city', allOf(cities))];
  return [chips, ...data.rows.filter(r => !placeFilter.city || r.city === placeFilter.city).map(row => {
    const city = CITIES[row.city], points = spots(row.city);
    const have = [...row.places, ...row.foods].map(i => plain(i.name));
    const fresh = ([name]) => !have.some(n => n.includes(plain(name)) || plain(name).includes(n));
    const wanted = FOOD_WORDS.filter(w => row.foods.some(f => new RegExp(`\\b${w}\\b`).test(plain(f.name))));
    // Places matching the dishes typed in come first.
    const score = ([, , note]) => wanted.some(w => plain(note).includes(w)) ? 0 : 1;
    const suggest = (list, n) => list.filter(fresh)
      .sort((a, b) => near ? (distance(points, a[1]) ?? 1e9) - (distance(points, b[1]) ?? 1e9) : score(a) - score(b)).slice(0, n)
      .map(x => {
        const url = mapsSearch(`${x[0]} ${row.city}`);
        const el = card([score(x) ? '' : '★ ', link(x[0], url)], `${x[2]} · ${x[1]}${kmText(distance(points, x[1]))}`, link('Google Map', url, 'btn'));
        el.append(photoResults(x[0], row.city));
        return el;
      });
    const mine = (list, icon) => list.map(i => {
      const url = i.url || mapsSearch(`${i.name} ${row.city}`);
      const el = card([icon + ' ', link(i.name, url)], null, link('Google Map', url, 'btn'),
        link('Ăn gì gần đây', mapsSearch(`restaurants near ${i.name} ${row.city}`), 'btn'));
      el.append(photoResults(i.name, row.city || 'Japan'));
      return el;
    });
    return section(`${fmtDate(row.date)}${row.city ? ' · ' + row.city : ''}`,
      see && mine(row.places, '📍'), food && mine(row.foods, '🍜'),
      city && food && [h('p', { className: 'mute' }, 'Gợi ý quán ăn' + (wanted.length ? ' (★ đúng món bạn chọn)' : '')), suggest(city.food, 4)],
      city && see && [h('p', { className: 'mute' }, 'Gợi ý tham quan'), suggest(city.see, 3)],
      h('div', { className: 'links' }, food && wanted.map(w => link(`Tìm thêm ${w}`, mapsSearch(`${w} ${row.city} Japan`), 'btn')),
        link('Tìm thêm trên Maps', mapsSearch(`${food ? 'best food' : 'things to do'} ${row.city || 'Japan'}`), 'btn')));
  })];
}

// ---------- tab 3: shopping ----------
let shopSort = 'big';
// Coordinates of what's on the itinerary: from long Maps links, else from an area name inside the place name.
const spots = city => data.rows.filter(r => r.city === city).flatMap(r => [...r.places, ...r.foods]).map(i => {
  const c = coordsFromUrl(i.url);
  if (c) return c;
  const area = Object.keys(AREAS).find(a => plain(i.name).includes(plain(a)));
  const known = [...(CITIES[city]?.food || []), ...(CITIES[city]?.see || [])].find(x => plain(i.name).includes(plain(x[0])));
  return AREAS[area || known?.[1]] || null;
}).filter(Boolean);

function shopView() {
  const cities = myCities();
  if (!cities.length) return [h('p', { className: 'empty' }, 'Chọn thành phố trong Lịch trình để xem chỗ mua sắm.')];
  const chips = h('div', { className: 'chips' }, [['big', 'To & nổi tiếng trước'], ['near', 'Gần chỗ tao đi']].map(([k, t]) =>
    h('button', { ariaPressed: String(shopSort === k), onclick: () => { shopSort = k; render(); } }, t)));
  return [chips, ...cities.map(c => {
    const at = spots(c);
    let list = (CITIES[c]?.shop || []).map(([name, area, note]) => ({ name, area, note, d: distance(at, area) }));
    if (shopSort === 'near') list = [...list].sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    return section(c,
      shopSort === 'near' && !at.length && h('p', { className: 'mute' }, 'Chưa xác định được vị trí các điểm bạn nhập, nên giữ thứ tự nổi tiếng. Dán link Maps dạng dài (có @toạ-độ) để tính khoảng cách.'),
      list.map(s => {
        const el = card(link(s.name, mapsSearch(`${s.name} ${c}`)), `${s.note} · ${s.area}${kmText(s.d)}`, link('Google Map', mapsSearch(`${s.name} ${c}`), 'btn'));
        el.append(photoResults(s.name, c));
        return el;
      }),
      h('div', { className: 'links' }, link(`Xem tất cả chỗ mua sắm ở ${c}`, mapsSearch(`shopping in ${c} Japan`), 'btn')));
  })];
}

// ---------- tab 4: references ----------
// Each topic has several keyword sets (Vietnamese, English, Japanese); {x} is a place, dish or city from the itinerary.
const TOPICS = {
  'Địa điểm đi': ['{x} review', '{x} kinh nghiệm du lịch', '{x} travel guide', '{x} 観光'],
  'Ăn chơi': ['{x} ăn gì', '{x} must eat', '{x} vlog', '{x} グルメ'],
  'Góc chụp ảnh': ['{x} góc chụp ảnh', '{x} check in', '{x} photo spot', '{x} 映え'],
};
// TikTok's own search page often fails without login, so its results are reached through Google.
const APPS = {
  TikTok: q => 'https://www.google.com/search?q=' + encodeURIComponent('site:tiktok.com ' + q),
  Facebook: q => 'https://www.facebook.com/search/posts/?q=' + encodeURIComponent(q),
  Instagram: q => 'https://www.google.com/search?q=' + encodeURIComponent('site:instagram.com ' + q),
  YouTube: q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q),
};
const filter = { app: '', topic: '', city: '' };
const appOf = url => /tiktok\.com/i.test(url) ? 'TikTok' : /facebook\.com|fb\.watch/i.test(url) ? 'Facebook' : /instagram\.com/i.test(url) ? 'Instagram' : /youtu\.?be/i.test(url) ? 'YouTube' : '';

// TikTok and YouTube publish a thumbnail for a known video link without any key; other sites don't.
function savedPreview(url) {
  const box = h('div', {}), app = appOf(url);
  const api = app === 'TikTok' ? 'https://www.tiktok.com/oembed?url=' : app === 'YouTube' ? 'https://www.youtube.com/oembed?format=json&url=' : '';
  if (api) getJson(api + encodeURIComponent(url))
    .then(d => cleanUrl(d.thumbnail_url) && box.append(h('div', { className: 'photos videos' }, thumb(cleanUrl(d.thumbnail_url), String(d.author_name || app), url, String(d.title || app), String(d.title || '')))))
    .catch(() => {}); // no preview: the card's own link still works
  return box;
}

function refView() {
  const cities = myCities().length ? myCities() : ['Tokyo', 'Kyoto', 'Osaka'];
  if (!cities.includes(filter.city)) filter.city = '';
  const apps = filter.app ? [filter.app] : Object.keys(APPS);
  const topics = Object.keys(TOPICS).filter(t => !filter.topic || t === filter.topic);
  const saved = data.saved.filter(s => !filter.app || appOf(s.url) === filter.app);

  const explore = (title, city, icon, only) => {
    const subject = title.startsWith('Khám phá') ? city : `${title} ${city}`;
    const list = only && !filter.topic ? only : topics;
    const words = list.flatMap(t => TOPICS[t]).map(k => k.replace('{x}', subject));
    const el = h('div', { className: 'card' }, h('h3', {}, `${icon} ${title}`));
    el.append(subject === city ? photoResults(city, 'Japan') : photoResults(title, city),
      ...apps.map(a => h('div', { className: 'keywords' }, h('b', {}, a), h('div', { className: 'chips' },
        words.map(w => link(w.replace(subject, '').trim(), APPS[a](w), 'btn'))))));
    return el;
  };
  const rows = data.rows.filter(r => r.city && (!filter.city || r.city === filter.city));
  const done = new Set();
  const once = key => !done.has(key) && done.add(key);
  return [
    section('Bộ lọc', chipRow(filter, 'app', allOf(Object.keys(APPS))), chipRow(filter, 'topic', allOf(Object.keys(TOPICS))), chipRow(filter, 'city', allOf(cities))),
    section('Link đã lưu',
      saved.map(s => {
        const el = card(s.name, appOf(s.url), link('Mở', s.url, 'btn'),
          h('button', { onclick: () => confirm(`Xoá "${s.name}"?`) && save({ [`saved/${s.id}`]: null }) }, 'Xoá'));
        el.append(savedPreview(s.url));
        return el;
      }),
      h('button', { className: 'add', onclick: () => ask('Lưu video / bài viết', linkFields('Tên', 'Link TikTok / Facebook / Instagram / YouTube'), v => {
        const url = cleanUrl(v.url);
        if (!v.name || !url) return alert('Cần có tên và link bắt đầu bằng http.');
        save({ [`saved/${uid()}`]: { name: v.name, url } });
      }) }, '+ Dán link hay vừa thấy')),
    ...(filter.city ? [filter.city] : cities).map(c => section(c,
      rows.filter(r => r.city === c).flatMap(r => [
        ...r.places.filter(i => once(c + i.name)).map(i => explore(i.name, c, '📍', ['Địa điểm đi', 'Góc chụp ảnh'])),
        ...r.foods.filter(i => once(c + i.name)).map(i => explore(i.name, c, '🍜', ['Ăn chơi']))]),
      explore(`Khám phá thêm ${c}`, c, '🧭'))),
  ];
}

// ---------- shell ----------
const VIEWS = { plan: planView, check: checkView, places: placesView, shop: shopView, ref: refView };
let tab = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'plan';

function render() {
  seen.disconnect();
  const note = [tripId && 'Lịch chung', status].filter(Boolean).join(' · ');
  $('#view').replaceChildren(...[note && h('p', { className: 'mute' }, note), ...VIEWS[tab]()].flat(Infinity).filter(Boolean));
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
}
$('#tabs').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  tab = b.dataset.tab; history.replaceState(null, '', '#' + tab); render(); scrollTo(0, 0);
};

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $('meta[name=theme-color]').content = t === 'dark' ? '#262624' : '#faf9f5';
}
setTheme(store.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; store.set('theme', t); setTheme(t); };

$('#settings').onclick = () => {
  const url = location.origin + location.pathname + (tripId ? '?t=' + tripId : '');
  const share = h('button', { type: 'button', onclick: async () => {
    try { navigator.share ? await navigator.share({ title: document.title, url }) : (await navigator.clipboard.writeText(url), alert('Đã copy link')); } catch { /* user closed the share sheet */ }
  } }, tripId ? 'Chia sẻ link lịch chung' : 'Chia sẻ link app');
  ask('Cài đặt & chia sẻ',
    [DB && { name: 'join', label: 'Mở lịch chung: dán link được gửi', placeholder: 'https://…?t=…' },
      { name: 'email', type: 'email', label: data.ov ? 'Đã đăng ký ảnh ✓ (nhập email nếu muốn đăng ký lại)' : 'Thêm lượt tìm ảnh: nhập email để đăng ký miễn phí với Openverse', placeholder: 'email của bạn' }].filter(Boolean),
    v => {
      if (v.email) registerOpenverse(v.email)
        .then(() => alert('Đã đăng ký. Mở email từ Openverse và bấm link xác nhận thì mới được thêm lượt.'))
        .catch(e => alert(`Chưa đăng ký được (lỗi ${e.message}). Thử lại sau.`));
      const id = tripFrom(v.join);
      if (id) return location.assign('?t=' + id);
      if (v.join) alert('Link này không có mã lịch chung.');
      render();
    },
    [h('div', { className: 'links' }, DB && !tripId && h('button', { type: 'button', className: 'primary', onclick: createSharedTrip }, 'Tạo link chung'), share),
      tripId && h('p', { className: 'mute' }, 'Ai có link này đều sửa và xoá được lịch trình.'),
      !DB && h('p', { className: 'mute' }, 'Chưa bật lịch chung (xem README), dữ liệu chỉ nằm trên máy này.'),
      h('p', { className: 'mute' }, 'iPhone: mở link bằng Safari → nút Chia sẻ → “Thêm vào MH chính”.')].filter(Boolean));
};

// ---------- weather (Open-Meteo, no key) ----------
const ICON = code => code === 0 ? ['☀️', 'Nắng'] : code <= 2 ? ['🌤', 'Ít mây'] : code === 3 ? ['☁️', 'Nhiều mây'] : code <= 48 ? ['🌫', 'Sương'] :
  code <= 67 ? ['🌧', 'Mưa'] : code <= 77 ? ['❄️', 'Tuyết'] : code <= 82 ? ['🌦', 'Mưa rào'] : code <= 86 ? ['🌨', 'Mưa tuyết'] : ['⛈', 'Dông'];

function drawWeather(d) {
  $('#weather').className = '';
  $('#weather').replaceChildren(...d.time.map((day, i) => {
    const [icon, text] = ICON(d.weather_code[i]);
    return h('div', { title: text }, new Date(day + 'T00:00').toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric' }),
      h('i', { role: 'img', ariaLabel: text }, icon), `${Math.round(d.temperature_2m_max[i])}°`, h('small', {}, `${Math.round(d.temperature_2m_min[i])}°`));
  }));
}
async function loadWeather() {
  const city = $('#wcity').value, [lat, lon] = cityAt(city);
  const cached = store.get('wx:' + city);
  if (cached) drawWeather(cached); else { $('#weather').className = 'msg'; $('#weather').textContent = 'Đang tải thời tiết…'; }
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FTokyo&forecast_days=7`);
    if (!r.ok) throw new Error();
    const { daily } = await r.json();
    store.set('wx:' + city, daily);
    if ($('#wcity').value === city) drawWeather(daily);
  } catch {
    if (!cached && $('#wcity').value === city) { $('#weather').className = 'msg'; $('#weather').textContent = 'Không tải được thời tiết (mất mạng?).'; }
  }
}
function fillWeatherCities() {
  const mine = myCities();
  const picked = store.get('wcity');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  const next = data.rows.find(r => r.date === today)?.city || mine[0] || 'Tokyo';
  const sel = $('#wcity'), before = sel.value;
  sel.replaceChildren(...[...new Set([...mine, ...allCities])].map(c => h('option', { value: c }, '⛅ ' + c)));
  sel.value = allCities.includes(picked) ? picked : next;
  if (sel.value !== before) loadWeather();
}
$('#wcity').onchange = () => { store.set('wcity', $('#wcity').value); loadWeather(); };

new ResizeObserver(() => document.documentElement.style.setProperty('--top', $('#top').offsetHeight + 'px')).observe($('#top'));
render();
fillWeatherCities();
listen();
flush();
// iOS drops connections in the background, so reconnect on return.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { listen(); flush(); loadWeather(); } });
addEventListener('online', () => { listen(); flush(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
