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
const snapshot = () => { const tree = current(); return { ...toData(tree, allCities), gkey: typeof tree.gkey === 'string' ? tree.gkey : '' }; };
let data = snapshot();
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
  for (const key of ['rows', 'saved']) for (const [k, v] of Object.entries(server[key] || {})) patch[`${key}/${k}`] = v;
  if (gkey()) patch.gkey = gkey();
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

// ---------- live results: Google Places (names, ratings, photos) + YouTube (video thumbnails) ----------
// One API key for both. Instagram/Facebook/TikTok have no search API, so those stay as links.
const gkey = () => data.gkey || store.get('gkey', '');
const getJson = async (url, opts) => {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message || r.status);
  return r.json();
};
const decode = text => new DOMParser().parseFromString(String(text), 'text/html').documentElement.textContent; // inert: no scripts run

async function searchPlaces(query) {
  const { places = [] } = await getJson('https://places.googleapis.com/v1/places:searchText', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': gkey(),
      'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.googleMapsUri,places.photos' },
    body: JSON.stringify({ textQuery: query, pageSize: 5, languageCode: 'vi' }) });
  return places.map(x => ({ name: x.displayName?.text || '', address: x.formattedAddress || '', rating: x.rating, votes: x.userRatingCount,
    url: cleanUrl(x.googleMapsUri), photos: (x.photos || []).slice(0, 10).map(ph => ({
      src: `https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=400&key=${encodeURIComponent(gkey())}`,
      by: ph.authorAttributions?.[0]?.displayName || 'Google Maps' })) }));
}
async function searchVideos(query) {
  const { items = [] } = await getJson('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({
    part: 'snippet', type: 'video', maxResults: 6, safeSearch: 'moderate', relevanceLanguage: 'vi', q: query, key: gkey() }));
  return items.map(v => ({ title: decode(v.snippet.title), by: decode(v.snippet.channelTitle),
    src: cleanUrl(v.snippet.thumbnails?.medium?.url), url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id.videoId) }));
}

const cache = new Map(); // memory only: Google's terms don't allow storing results
const cached = (kind, query, fn) => {
  const k = [gkey(), kind, query].join('|');
  if (!cache.has(k)) cache.set(k, fn(query).catch(e => { cache.delete(k); throw e; }));
  return cache.get(k);
};
// Fetch only when the box scrolls into view: every search and photo counts against the quota.
const seen = new IntersectionObserver(entries => entries.filter(e => e.isIntersecting).forEach(e => { seen.unobserve(e.target); e.target.load(); }), { rootMargin: '150px' });
function lazy(fill) {
  const box = h('div', {});
  if (!gkey()) return box;
  box.load = async () => {
    box.replaceChildren(h('span', { className: 'mute' }, 'Đang tìm…'));
    try { box.replaceChildren(...[await fill()].flat(Infinity).filter(Boolean)); }
    catch (e) { box.replaceChildren(h('button', { onclick: box.load }, `Lỗi: ${e.message}. Thử lại`)); }
  };
  seen.observe(box);
  return box;
}

const thumb = (src, by, href, alt, text) => h('a', { href, target: '_blank', rel: 'noopener', title: text || by },
  h('img', { src, alt, loading: 'lazy' }), text && h('span', {}, text), h('small', {}, by));
function strip(place, count) {
  const row = h('div', { className: 'photos' });
  const show = (from, to) => row.append(...place.photos.slice(from, to).map(x => thumb(x.src, x.by, place.url || x.src, `${place.name} (${x.by})`)));
  show(0, count);
  return [row, place.photos.length > count && h('button', { className: 'add', onclick: e => { show(count, 10); e.target.remove(); } }, `Xem đủ ${place.photos.length} ảnh`)];
}
const placeInfo = (x, photos) => h('div', { className: 'place' },
  h('h4', {}, link(x.name, x.url || mapsSearch(x.name))),
  h('p', { className: 'mute' }, [x.rating && `★ ${x.rating} (${x.votes || 0} đánh giá)`, x.address].filter(Boolean).join(' · ')),
  strip(x, photos));
// Specific places matching what was typed. A vague name ("ramen ngon") gets several candidates.
const placeResults = (query, limit = 5) => lazy(async () => {
  const list = (await cached('places', query, searchPlaces)).slice(0, limit);
  return list.length ? list.map((x, i) => placeInfo(x, i ? 2 : 3)) : h('span', { className: 'mute' }, 'Google không tìm thấy. Thử tên đầy đủ hơn.');
});
const videoResults = query => lazy(async () => {
  const list = await cached('videos', query, searchVideos);
  return list.length && h('div', { className: 'photos videos' }, list.map(v => thumb(v.src, v.by, v.url, v.title, v.title)));
});
const keyNotice = () => !gkey() && h('p', { className: 'notice' }, 'Chưa có ảnh: cần Google API key. Bấm ⚙︎ để dán (cách lấy trong README).');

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
  return [keyNotice(), chips, ...data.rows.filter(r => !placeFilter.city || r.city === placeFilter.city).map(row => {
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
        el.append(placeResults(`${x[0]} ${row.city} Japan`, 1));
        return el;
      });
    const mine = (list, icon) => list.map(i => {
      const url = i.url || mapsSearch(`${i.name} ${row.city}`);
      const el = card([icon + ' ', link(i.name, url)], null, link('Google Map', url, 'btn'),
        link('Ăn gì gần đây', mapsSearch(`restaurants near ${i.name} ${row.city}`), 'btn'));
      el.append(placeResults(`${i.name} ${row.city || ''} Japan`));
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
  return [keyNotice(), chips, ...cities.map(c => {
    const at = spots(c);
    let list = (CITIES[c]?.shop || []).map(([name, area, note]) => ({ name, area, note, d: distance(at, area) }));
    if (shopSort === 'near') list = [...list].sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    return section(c,
      shopSort === 'near' && !at.length && h('p', { className: 'mute' }, 'Chưa xác định được vị trí các điểm bạn nhập, nên giữ thứ tự nổi tiếng. Dán link Maps dạng dài (có @toạ-độ) để tính khoảng cách.'),
      list.map(s => {
        const el = card(link(s.name, mapsSearch(`${s.name} ${c}`)), `${s.note} · ${s.area}${kmText(s.d)}`, link('Google Map', mapsSearch(`${s.name} ${c}`), 'btn'));
        el.append(placeResults(`${s.name} ${c} Japan`, 1));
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

  const explore = (title, subject, icon, only) => {
    const list = only && !filter.topic ? only : topics;
    const words = list.flatMap(t => TOPICS[t]).map(k => k.replace('{x}', subject));
    const el = h('div', { className: 'card' }, h('h3', {}, `${icon} ${title}`));
    el.append(placeResults(`${subject} Japan`, 1), videoResults(`${subject} ${TOPICS[list[0]][0].replace('{x}', '').trim()}`),
      ...apps.map(a => h('div', { className: 'keywords' }, h('b', {}, a), h('div', { className: 'chips' },
        words.map(w => link(w.replace(subject, '').trim(), APPS[a](w), 'btn'))))));
    return el;
  };
  const rows = data.rows.filter(r => r.city && (!filter.city || r.city === filter.city));
  const done = new Set();
  const once = key => !done.has(key) && done.add(key);
  return [
    keyNotice(),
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
        ...r.places.filter(i => once(c + i.name)).map(i => explore(i.name, `${i.name} ${c}`, '📍', ['Địa điểm đi', 'Góc chụp ảnh'])),
        ...r.foods.filter(i => once(c + i.name)).map(i => explore(i.name, `${i.name} ${c}`, '🍜', ['Ăn chơi']))]),
      explore(`Khám phá thêm ${c}`, c, '🧭'))),
  ];
}

// ---------- shell ----------
const VIEWS = { plan: planView, places: placesView, shop: shopView, ref: refView };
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
      { name: 'gkey', label: tripId ? 'Google API key (ảnh, video). Cả nhóm có link lịch chung sẽ dùng chung key này' : 'Google API key (ảnh, video)', type: 'password', value: gkey() }].filter(Boolean),
    v => {
      store.set('gkey', v.gkey); cache.clear();
      if (tripId && v.gkey !== data.gkey) save({ gkey: v.gkey || null });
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
