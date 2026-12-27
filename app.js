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
localStorage.removeItem('token'); // left over from the old publish-to-GitHub flow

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
let data = toData(current(), allCities);
const persist = () => { store.set('server:' + slot, server); store.set('pending:' + slot, pending); };

let status = '', stale = false;
const setStatus = s => { if (s !== status) { status = s; redraw(); } };
// Re-rendering would close an open date picker or dropdown, so wait until it loses focus.
function redraw() {
  stale = !!document.activeElement?.matches('#view input, #view select');
  if (!stale) render();
}
document.addEventListener('focusout', () => setTimeout(() => stale && redraw()));

function refresh() {
  const next = toData(current(), allCities);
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
  for (const key of ['rows', 'saved']) for (const [k, v] of Object.entries(server[key] || {})) patch[`${key}/${k}`] = v;
  store.set('pending:' + id, Object.keys(patch).length ? [patch] : []);
  store.set('tripId', id);
  location.assign('?t=' + id);
}

// ---------- dialog ----------
function ask(title, fields, onOk, extra = []) {
  const form = $('#form');
  const inputs = fields.map(f => h('input', { id: 'f_' + f.name, name: f.name, placeholder: f.placeholder || '', required: !!f.required, value: f.value || '', type: f.type || 'text', autocomplete: 'off' }));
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
function cell(row, key, label) {
  return h('td', {},
    row[key].map(it => h('div', { className: 'item' },
      link(it.name, it.url || mapsSearch(`${it.name} ${row.city || 'Japan'}`)),
      h('button', { className: 'x', ariaLabel: 'Xoá ' + it.name, onclick: () => confirm(`Xoá "${it.name}"?`) && save({ [`rows/${row.id}/${key}/${it.id}`]: null }) }, '✕'))),
    h('button', { className: 'add', ariaLabel: 'Thêm ' + label, onclick: () => ask('Thêm ' + label, linkFields('Tên', 'Link Google Map'), v => {
      if (!v.name) return;
      save({ [`rows/${row.id}/${key}/${uid()}`]: { name: v.name, url: cleanUrl(v.url) } });
    }) }, '+'));
}

function planView() {
  const head = h('div', { className: 'head' }, h('h2', {}, 'Lịch trình'),
    h('button', { onclick: () => save({ [`rows/${uid()}`]: { pos: Date.now(), date: '', city: data.rows.at(-1)?.city || 'Tokyo' } }) }, '+ Ngày'),
    h('button', { className: 'primary', onclick: () => save(Object.fromEntries(sortByDate(data.rows).map((r, i) => [`rows/${r.id}/pos`, i]))) }, '↕ Sắp xếp'));
  const rows = data.rows.map(row => {
    const date = h('input', { type: 'date', value: row.date, ariaLabel: 'Ngày' });
    date.onchange = () => save({ [`rows/${row.id}/date`]: date.value });
    const city = h('select', { ariaLabel: 'Thành phố' }, ['', ...allCities].map(c => h('option', { value: c }, c || '—')));
    city.value = row.city;
    city.onchange = () => save({ [`rows/${row.id}/city`]: city.value });
    return h('tr', {},
      h('td', {}, date, h('button', { className: 'x', onclick: () => confirm('Xoá cả ngày này?') && save({ [`rows/${row.id}`]: null }) }, '✕ xoá ngày')),
      h('td', {}, city), cell(row, 'places', 'địa điểm'), cell(row, 'foods', 'quán ăn'));
  });
  return [head,
    h('table', {}, h('thead', {}, h('tr', {}, ['Ngày', 'Thành phố', 'Địa điểm', 'Ăn uống'].map(t => h('th', {}, t)))), h('tbody', {}, rows)),
    !rows.length && h('p', { className: 'empty' }, 'Bấm “+ Ngày” để bắt đầu.')];
}

// ---------- photos ----------
// Google Places (needs the user's own key, max 10 per place) when set, otherwise Wikimedia Commons (free, no key).
// Instagram/TikTok/Facebook offer no photo API for this, so they stay as search buttons.
const gkey = () => store.get('gkey', '');
const getJson = async (url, opts) => { const r = await fetch(url, opts); if (!r.ok) throw new Error(r.status); return r.json(); };

async function googlePhotos(query) {
  const { places } = await getJson('https://places.googleapis.com/v1/places:searchText', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': gkey(), 'X-Goog-FieldMask': 'places.photos' },
    body: JSON.stringify({ textQuery: query, pageSize: 1 }) });
  return (places?.[0]?.photos || []).slice(0, 10).map(ph => ({
    src: `https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=400&key=${encodeURIComponent(gkey())}`,
    page: cleanUrl(ph.authorAttributions?.[0]?.uri), by: ph.authorAttributions?.[0]?.displayName || 'Google Maps' }));
}
async function wikiPhotos(query) {
  const d = await getJson('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search',
    gsrnamespace: 6, gsrlimit: 10, gsrsearch: query + ' filetype:bitmap', prop: 'imageinfo', iiprop: 'url', iiurlwidth: 400 }));
  return Object.values(d.query?.pages || {}).sort((a, b) => a.index - b.index).flatMap(x => x.imageinfo || [])
    .map(i => ({ src: cleanUrl(i.thumburl), page: cleanUrl(i.descriptionurl), by: 'Wikimedia Commons' })).filter(i => i.src);
}

const DISH = { 'bo kobe': 'Kobe beef', 'hai san': 'Japanese seafood', lau: 'nabe hot pot', luon: 'unagi' };
const photoCache = new Map();
function findPhotos(name, city, dish) {
  const key = [gkey(), name, city, dish].join('|');
  if (!photoCache.has(key)) photoCache.set(key, (async () => {
    const list = await (gkey() ? googlePhotos(`${name} ${city} Japan`) : wikiPhotos(name));
    if (list.length || !dish) return { list };
    return { list: await wikiPhotos(DISH[dish] || dish), dish };
  })().catch(e => { photoCache.delete(key); throw e; }));
  return photoCache.get(key);
}

async function fillPhotos(box, name, city, dish) {
  box.replaceChildren(h('span', { className: 'mute' }, 'Đang tải ảnh…'));
  try {
    const found = await findPhotos(name, city, dish);
    box.replaceChildren(...[
      found.dish && h('p', { className: 'mute' }, `Ảnh minh hoạ món ${found.dish}, không phải ảnh của quán này.`),
      found.list.length ? h('div', { className: 'photos' }, found.list.map(x => h('a', { href: x.page || x.src, target: '_blank', rel: 'noopener', title: x.by },
        h('img', { src: x.src, alt: `${name} (${x.by})`, loading: 'lazy' }), h('small', {}, x.by))))
        : h('span', { className: 'mute' }, 'Chưa tìm được ảnh. Bấm Google Map để xem ảnh.'),
    ].filter(Boolean));
  } catch (e) {
    box.replaceChildren(h('button', { onclick: () => fillPhotos(box, name, city, dish) }, `Lỗi tải ảnh (${e.message}). Thử lại`));
  }
}

// Load only when the card scrolls into view.
const seen = new IntersectionObserver(entries => entries.filter(e => e.isIntersecting).forEach(e => { seen.unobserve(e.target); e.target.load(); }), { rootMargin: '200px' });

function withPhotos(el, name, city, dish) {
  const box = h('div', {});
  box.load = () => fillPhotos(box, name, city, dish);
  // Google bills per photo, so with a key it loads on tap.
  if (gkey()) box.append(h('button', { className: 'add', onclick: box.load }, '📷 Xem ảnh'));
  else seen.observe(box);
  el.append(box, h('div', { className: 'links' },
    link('Instagram', APPS.Instagram('', plain(name).replace(/[^a-z0-9]/g, '')), 'btn'),
    link('TikTok', APPS.TikTok(`${name} ${city}`), 'btn')));
  return el;
}

// ---------- tab 2: places ----------
const fmtDate = d => d ? new Date(d + 'T00:00').toLocaleDateString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric' }) : 'Chưa chọn ngày';
const section = (title, ...body) => h('section', {}, h('div', { className: 'head' }, h('h2', {}, title)), ...body);
const card = (title, note, ...links) => h('div', { className: 'card' }, h('h3', {}, title), note && h('p', { className: 'mute' }, note), h('div', { className: 'links' }, links));
const myCities = () => [...new Set(data.rows.map(r => r.city).filter(Boolean))];
const FOOD_WORDS = ['ramen', 'sushi', 'tonkatsu', 'gyukatsu', 'udon', 'soba', 'takoyaki', 'okonomiyaki', 'tempura', 'yakitori', 'sukiyaki', 'wagyu', 'matcha', 'mochi', 'kushikatsu', 'bo kobe', 'hai san', 'lau', 'luon'];

function placesView() {
  if (!data.rows.length) return [h('p', { className: 'empty' }, 'Nhập lịch trình ở mục đầu tiên trước nhé.')];
  seen.disconnect();
  return data.rows.map(row => {
    const city = CITIES[row.city];
    const have = [...row.places, ...row.foods].map(i => plain(i.name));
    const fresh = ([name]) => !have.some(n => n.includes(plain(name)) || plain(name).includes(n));
    const wanted = FOOD_WORDS.filter(w => row.foods.some(f => new RegExp(`\\b${w}\\b`).test(plain(f.name))));
    // Places matching the dishes typed in come first.
    const score = ([, , note]) => wanted.some(w => plain(note).includes(w)) ? 0 : 1;
    const dishOf = text => FOOD_WORDS.find(w => new RegExp(`\\b${w}\\b`).test(plain(text)));
    const suggest = (list, n, isFood) => list.filter(fresh).sort((a, b) => score(a) - score(b)).slice(0, n).map(x => {
      const url = mapsSearch(`${x[0]} ${row.city}`);
      return withPhotos(card([score(x) ? '' : '★ ', link(x[0], url)], `${x[2]} · ${x[1]}`, link('Google Map', url, 'btn')), x[0], row.city, isFood && dishOf(x[2]));
    });
    const mine = (list, icon, isFood) => list.map(i => {
      const url = i.url || mapsSearch(`${i.name} ${row.city}`);
      return withPhotos(card([icon + ' ', link(i.name, url)], null, link('Google Map', url, 'btn'),
        link('Ăn gì gần đây', mapsSearch(`restaurants near ${i.name} ${row.city}`), 'btn')), i.name, row.city, isFood && dishOf(i.name));
    });
    return section(`${fmtDate(row.date)}${row.city ? ' · ' + row.city : ''}`,
      mine(row.places, '📍'), mine(row.foods, '🍜', true),
      city && [h('p', { className: 'mute' }, 'Gợi ý quán ăn' + (wanted.length ? ' (★ đúng món bạn chọn)' : '')), suggest(city.food, 4, true),
        h('p', { className: 'mute' }, 'Gợi ý tham quan'), suggest(city.see, 3)],
      h('div', { className: 'links' }, wanted.map(w => link(`Tìm thêm ${w}`, mapsSearch(`${w} ${row.city} Japan`), 'btn')),
        link('Tìm thêm trên Maps', mapsSearch(`best food ${row.city || 'Japan'}`), 'btn')));
  });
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
    let list = (CITIES[c]?.shop || []).map(([name, area, note]) => ({ name, area, note, d: at.length && AREAS[area] ? Math.min(...at.map(p => km(p, AREAS[area]))) : null }));
    if (shopSort === 'near') list = [...list].sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    return section(c,
      shopSort === 'near' && !at.length && h('p', { className: 'mute' }, 'Chưa xác định được vị trí các điểm bạn nhập, nên giữ thứ tự nổi tiếng. Dán link Maps dạng dài (có @toạ-độ) để tính khoảng cách.'),
      list.map(s => card(link(s.name, mapsSearch(`${s.name} ${c}`)), `${s.note} · ${s.area}${s.d !== null ? ` · cách ~${s.d < 1 ? '<1' : Math.round(s.d)} km` : ''}`, link('Google Map', mapsSearch(`${s.name} ${c}`), 'btn'))),
      h('div', { className: 'links' }, link(`Xem tất cả chỗ mua sắm ở ${c}`, mapsSearch(`shopping in ${c} Japan`), 'btn')));
  })];
}

// ---------- tab 4: references ----------
const TOPICS = { 'Địa điểm đi': 'du lịch', 'Ăn chơi': 'ăn gì', 'Góc chụp ảnh': 'chụp ảnh' };
const TAGS = { 'Địa điểm đi': 'travel', 'Ăn chơi': 'food', 'Góc chụp ảnh': 'photospot' };
const APPS = {
  TikTok: (q) => 'https://www.tiktok.com/search?q=' + encodeURIComponent(q),
  Facebook: (q) => 'https://www.facebook.com/search/posts/?q=' + encodeURIComponent(q),
  Instagram: (q, tag) => `https://www.instagram.com/explore/tags/${tag}/`,
};
const filter = { app: '', topic: '', city: '' };
const appOf = url => /tiktok\.com/i.test(url) ? 'TikTok' : /facebook\.com|fb\.watch/i.test(url) ? 'Facebook' : /instagram\.com/i.test(url) ? 'Instagram' : '';

function refView() {
  const cities = myCities().length ? myCities() : ['Tokyo', 'Kyoto', 'Osaka'];
  if (!cities.includes(filter.city)) filter.city = '';
  const chips = (key, options) => h('div', { className: 'chips' }, ['', ...options].map(o =>
    h('button', { ariaPressed: String(filter[key] === o), onclick: () => { filter[key] = o; render(); } }, o || 'Tất cả')));
  const apps = filter.app ? [filter.app] : Object.keys(APPS);
  const saved = data.saved.filter(s => !filter.app || appOf(s.url) === filter.app);
  return [
    section('Bộ lọc', chips('app', Object.keys(APPS)), chips('topic', Object.keys(TOPICS)), chips('city', cities)),
    section('Link đã lưu',
      saved.map(s => card(s.name, appOf(s.url), link('Mở', s.url, 'btn'),
        h('button', { onclick: () => confirm(`Xoá "${s.name}"?`) && save({ [`saved/${s.id}`]: null }) }, 'Xoá'))),
      h('button', { className: 'add', onclick: () => ask('Lưu video / bài viết', linkFields('Tên', 'Link TikTok / Facebook / Instagram'), v => {
        const url = cleanUrl(v.url);
        if (!v.name || !url) return alert('Cần có tên và link bắt đầu bằng http.');
        save({ [`saved/${uid()}`]: { name: v.name, url } });
      }) }, '+ Dán link hay vừa thấy')),
    ...(filter.city ? [filter.city] : cities).map(c => section(c,
      Object.keys(TOPICS).filter(t => !filter.topic || t === filter.topic).map(t => card(t, null,
        apps.map(a => link(a, APPS[a](`${c} ${TOPICS[t]} Nhật Bản`, plain(c.split(' ')[0]).replace(/\W/g, '') + TAGS[t]), 'btn')))))),
  ];
}

// ---------- shell ----------
const VIEWS = { plan: planView, places: placesView, shop: shopView, ref: refView };
let tab = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'plan';

function render() {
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
      { name: 'gkey', label: 'Google Maps API key để lấy ảnh từ Google Maps (không bắt buộc, chỉ lưu trên máy này)', type: 'password', value: gkey() }].filter(Boolean),
    v => {
      store.set('gkey', v.gkey); photoCache.clear();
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
