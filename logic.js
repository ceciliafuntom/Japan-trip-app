// Pure helpers, shared by app.js and test.js.
const sortByDate = rows => [...rows].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')); // undated rows go last

// Accepts a bare link or the "Name\nhttps://maps.app.goo.gl/…" text Google Maps shares. Only http(s) survives.
const cleanUrl = text => (String(text || '').match(/https?:\/\/[^\s"'<>]+/i) || [''])[0];

const mapsSearch = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

// Coordinates are only present in long Google Maps links, not in maps.app.goo.gl short ones.
const coordsFromUrl = url => {
  const m = String(url).match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || String(url).match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  return m ? [+m[1], +m[2]] : null;
};

const km = (a, b) => {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) * r / 2), y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371;
};

const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// The trip is stored as keyed objects, so two people editing different things never overwrite each other.
// A patch is { 'rows/<id>/city': value, ... }; null deletes. Same shape as a Firebase PATCH.
const applyPatch = (tree, patch) => {
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.split('/').filter(Boolean), last = keys.pop();
    if ([...keys, last].includes('__proto__')) continue;
    let node = tree;
    for (const k of keys) node = node[k] && typeof node[k] === 'object' ? node[k] : (node[k] = {});
    if (value === null) delete node[last]; else node[last] = JSON.parse(JSON.stringify(value));
  }
  return tree;
};

const PICS = ['Nhim', 'Soc', 'Cả 2'];
const STATUSES = ['todo', 'done', 'backup'];

// A checklist task and its copies in Pending share one id: the patch that writes `fields` to all of them.
const syncPatch = (data, id, fields) => {
  const paths = [...(data.checklist.some(t => t.id === id) ? [`checklist/${id}`] : []),
    ...data.rows.filter(r => r.pending.some(p => p.id === id)).map(r => `rows/${r.id}/pending/${id}`)];
  return Object.fromEntries(paths.flatMap(path => fields ? Object.entries(fields).map(([k, v]) => [`${path}/${k}`, v]) : [[path, null]]));
};

// Tree → the arrays the views use. Everything from storage or the network goes through here.
const toData = (tree, cities) => {
  // Items never dragged have no pos: fall back to the creation time encoded in the id, which new pos values share.
  const order = ([id, i]) => typeof i?.pos === 'number' ? i.pos : parseInt(id.slice(0, -4), 36) || 0;
  const items = o => Object.entries(o || {}).sort((a, b) => order(a) - order(b) || a[0].localeCompare(b[0]))
    .map(([id, i]) => ({ id, name: String(i?.name || ''), url: cleanUrl(i?.url), pic: PICS.includes(i?.pic) ? i.pic : '', status: STATUSES.includes(i?.status) ? i.status : 'todo' }))
    .filter(i => i.name);
  const data = {
    rows: Object.entries(tree?.rows || {}).filter(([, r]) => typeof r?.pos === 'number') // no pos = leftover of a deleted day
      .sort(([a, x], [b, y]) => x.pos - y.pos || a.localeCompare(b))
      .map(([id, r]) => ({ id, date: /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date : '', city: cities.includes(r.city) ? r.city : '', places: items(r.places), foods: items(r.foods), pending: items(r.pending) })),
    saved: items(tree?.saved),
    checklist: items(tree?.checklist),
  };
  // Copies made before syncing existed may differ: show whichever side has a PIC or a non-default status.
  for (const task of data.checklist) {
    const copies = data.rows.flatMap(r => r.pending.filter(p => p.id === task.id));
    for (const c of copies) { task.pic ||= c.pic; if (task.status === 'todo') task.status = c.status; }
    for (const c of copies) Object.assign(c, { pic: task.pic, status: task.status });
  }
  return data;
};

if (typeof module !== 'undefined') module.exports = { sortByDate, cleanUrl, mapsSearch, coordsFromUrl, km, plain, applyPatch, syncPatch, toData, PICS, STATUSES };
