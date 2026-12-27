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

// ---------- data ----------
const empty = () => ({ updated: 0, rows: [], saved: [] });
// Everything from storage or the network goes through here.
function valid(d) {
  if (!d || !Array.isArray(d.rows)) return null;
  const items = a => (Array.isArray(a) ? a : []).map(i => ({ name: String(i?.name || ''), url: cleanUrl(i?.url) })).filter(i => i.name);
  return {
    updated: Number(d.updated) || 0,
    rows: d.rows.map(r => ({ id: String(r.id || uid()), date: /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date : '', city: allCities.includes(r.city) ? r.city : '', places: items(r.places), foods: items(r.foods) })),
    saved: items(d.saved),
  };
}
let data = valid(store.get('trip')) || empty();

// ---------- publish / sync (GitHub) ----------
// Site at <user>.github.io/<repo>/ publishes to data.json in that repo.
const gh = location.hostname.endsWith('.github.io')
  ? { owner: location.hostname.split('.')[0], repo: location.pathname.split('/')[1] || location.hostname } : null;
const api = () => `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/data.json`;
const token = () => store.get('token', '');
let readOnly = false, status = '', timer;

function commit() {
  data.updated = Date.now();
  store.set('trip', data);
  if (gh && token()) { store.set('dirty', true); status = 'Chưa đăng…'; clearTimeout(timer); timer = setTimeout(publish, 1500); }
  render();
}

async function fetchRemote() {
  try { // API is fresh; the static copy is the fallback when the anonymous rate limit is hit
    if (gh) {
      const r = await fetch(api(), { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json', ...(token() && { Authorization: 'Bearer ' + token() }) } });
      if (r.ok) return valid(await r.json());
    }
    const r = await fetch('data.json', { cache: 'no-store' });
    return r.ok ? valid(await r.json()) : null;
  } catch { return null; }
}

let publishing = false;
async function publish() {
  if (publishing) { timer = setTimeout(publish, 1500); return; }
  publishing = true;
  const sending = data.updated;
  try {
    const headers = { Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json' };
    const cur = await fetch(api(), { headers, cache: 'no-store' });
    if (!cur.ok && cur.status !== 404) throw new Error(cur.status);
    let sha;
    if (cur.ok) {
      const file = await cur.json();
      sha = file.sha;
      const remote = valid(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\n/g, '')), c => c.charCodeAt(0)))));
      // Someone else (another device) published since we last synced: never overwrite silently.
      if (remote?.updated && remote.updated !== store.get('synced', 0) &&
          !confirm('Bản trên mạng khác với bản bạn đã đồng bộ (sửa từ máy khác?).\nOK = ghi đè bằng bản trên máy này.\nCancel = lấy bản trên mạng, bỏ bản trên máy này.')) {
        data = remote; store.set('trip', data); store.set('synced', remote.updated); store.set('dirty', false); status = 'Đã lấy bản trên mạng'; render(); return;
      }
    }
    const bytes = new TextEncoder().encode(JSON.stringify(data, null, 1));
    const put = await fetch(api(), { method: 'PUT', headers, body: JSON.stringify({ message: 'Cập nhật lịch trình', sha, content: btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')) }) });
    if (!put.ok) throw new Error(put.status);
    store.set('synced', sending);
    if (data.updated === sending) { store.set('dirty', false); status = 'Đã đăng ✓'; }
  } catch (e) {
    status = `Chưa đăng được (${e.message}). Bấm ⚙︎ để thử lại.`;
  } finally { publishing = false; }
  render();
}

async function sync() {
  const remote = await fetchRemote();
  if (token() && store.get('dirty', false)) return publish();
  if (remote?.updated) {
    readOnly = !token();
    if (readOnly || remote.updated > data.updated) {
      data = remote; store.set('trip', data); store.set('synced', remote.updated); render();
    }
  }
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
    row[key].map((it, i) => h('div', { className: 'item' },
      link(it.name, it.url || mapsSearch(`${it.name} ${row.city || 'Japan'}`)),
      !readOnly && h('button', { className: 'x', ariaLabel: 'Xoá ' + it.name, onclick: () => confirm(`Xoá "${it.name}"?`) && (row[key].splice(i, 1), commit()) }, '✕'))),
    !readOnly && h('button', { className: 'add', ariaLabel: 'Thêm ' + label, onclick: () => ask('Thêm ' + label, linkFields('Tên', 'Link Google Map'), v => {
      if (!v.name) return;
      row[key].push({ name: v.name, url: cleanUrl(v.url) }); commit();
    }) }, '+'));
}

function planView() {
  const head = h('div', { className: 'head' }, h('h2', {}, 'Lịch trình'),
    !readOnly && h('button', { onclick: () => { data.rows.push({ id: uid(), date: '', city: data.rows.at(-1)?.city || 'Tokyo', places: [], foods: [] }); commit(); } }, '+ Ngày'),
    h('button', { className: 'primary', onclick: () => { data.rows = sortByDate(data.rows); readOnly ? render() : commit(); } }, '↕ Sắp xếp'));
  const rows = data.rows.map(row => {
    const date = h('input', { type: 'date', value: row.date, disabled: readOnly, ariaLabel: 'Ngày' });
    date.onchange = () => { row.date = date.value; commit(); };
    const city = h('select', { disabled: readOnly, ariaLabel: 'Thành phố' }, ['', ...allCities].map(c => h('option', { value: c }, c || '—')));
    city.value = row.city;
    city.onchange = () => { row.city = city.value; commit(); fillWeatherCities(); };
    return h('tr', {},
      h('td', {}, date, !readOnly && h('button', { className: 'x', onclick: () => confirm('Xoá cả ngày này?') && (data.rows = data.rows.filter(r => r !== row), commit()) }, '✕ xoá ngày')),
      h('td', {}, city), cell(row, 'places', 'địa điểm'), cell(row, 'foods', 'quán ăn'));
  });
  return [head,
    h('table', {}, h('thead', {}, h('tr', {}, ['Ngày', 'Thành phố', 'Địa điểm', 'Ăn uống'].map(t => h('th', {}, t)))), h('tbody', {}, rows)),
    !rows.length && h('p', { className: 'empty' }, readOnly ? 'Chưa có lịch trình.' : 'Bấm “+ Ngày” để bắt đầu.')];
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
        !readOnly && h('button', { onclick: () => confirm(`Xoá "${s.name}"?`) && (data.saved.splice(data.saved.indexOf(s), 1), commit()) }, 'Xoá'))),
      !readOnly && h('button', { className: 'add', onclick: () => ask('Lưu video / bài viết', linkFields('Tên', 'Link TikTok / Facebook / Instagram'), v => {
        const url = cleanUrl(v.url);
        if (!v.name || !url) return alert('Cần có tên và link bắt đầu bằng http.');
        data.saved.push({ name: v.name, url }); commit();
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
  const note = [readOnly && 'Chế độ xem · lịch tự cập nhật', status].filter(Boolean).join(' · ');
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
  const share = h('button', { type: 'button', onclick: async () => {
    const url = location.origin + location.pathname;
    try { navigator.share ? await navigator.share({ title: document.title, url }) : (await navigator.clipboard.writeText(url), alert('Đã copy link')); } catch { /* user closed the share sheet */ }
  } }, 'Chia sẻ link app');
  ask('Cài đặt & chia sẻ',
    [gh && { name: 'token', label: 'Mã chủ sở hữu (GitHub token), chỉ người được sửa mới cần', type: 'password', value: token() },
      { name: 'gkey', label: 'Google Maps API key để lấy ảnh từ Google Maps (không bắt buộc, chỉ lưu trên máy này)', type: 'password', value: gkey() }].filter(Boolean),
    (v => {
      store.set('gkey', v.gkey); photoCache.clear();
      if (!gh) return render();
      store.set('token', v.token); readOnly = false; status = '';
      if (v.token) { if (data.updated && data.updated !== store.get('synced', 0)) store.set('dirty', true); sync(); render(); }
      else { store.set('dirty', false); render(); sync(); }
    }),
    [h('div', { className: 'links' }, share),
      h('p', { className: 'mute' }, 'iPhone: mở link bằng Safari → nút Chia sẻ → “Thêm vào MH chính”.'),
      !gh && h('p', { className: 'mute' }, 'App chưa được đưa lên GitHub Pages nên dữ liệu chỉ nằm trên máy này.')].filter(Boolean));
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
const refresh = () => { if (!$('#dlg').open) sync().then(fillWeatherCities); };
refresh();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); loadWeather(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
