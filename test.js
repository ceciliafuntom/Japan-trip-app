const assert = require('assert');
const L = require('./logic.js');
assert.deepStrictEqual(L.sortByDate([{date:'2027-01-03'},{date:''},{date:'2027-01-01'},{date:'2027-01-02'}]).map(r => r.date), ['2027-01-01','2027-01-02','2027-01-03','']);
assert.strictEqual(L.cleanUrl('Quán A\nhttps://maps.app.goo.gl/abc'), 'https://maps.app.goo.gl/abc');
assert.strictEqual(L.cleanUrl('javascript:alert(1)'), '');
assert.deepStrictEqual(L.coordsFromUrl('https://www.google.com/maps/place/x/@35.1,139.2,17z/data=!3d35.6595!4d139.7005'), [35.6595, 139.7005]);
assert.strictEqual(L.coordsFromUrl('https://maps.app.goo.gl/abc'), null);
assert(Math.abs(L.km([35.681,139.767],[35.659,139.700]) - 6.5) < 0.5);
console.log('ok');
