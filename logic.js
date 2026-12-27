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

if (typeof module !== 'undefined') module.exports = { sortByDate, cleanUrl, mapsSearch, coordsFromUrl, km, plain };
