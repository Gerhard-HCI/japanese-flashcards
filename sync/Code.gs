/**
 * Sync for the Japanese flashcards site.
 * Runs in your own Google account and keeps only your study progress, inside this script.
 * It does not read your Gmail, Drive or anything else.
 *
 * Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 * Anyone who has the web app address can read and change this progress, so treat the address like a key.
 */
function doGet() {
  return ContentService.createTextOutput('Flashcard sync is running. Paste this address into Settings on the flashcards site.');
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    return answer_(sync_(JSON.parse(e.postData.contents)));
  } catch (err) {
    return answer_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function sync_(req) {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var id = all.id || Utilities.getUuid();
  var rev = Number(all.rev || 0);
  var since = req.id === id ? Number(req.rev || 0) : 0;
  var put = req.put || {}, write = {}, changed = false;
  Object.keys(put).forEach(function (k) {
    if (!/^[cdfs]:[\w:-]{1,40}$/.test(k) || !put[k] || typeof put[k] !== 'object') return;
    var had = all['k/' + k] ? JSON.parse(all['k/' + k]).v : null;
    var joined = merge_(had, put[k]);
    if (had && canon_(had) === canon_(joined)) return;
    var text = JSON.stringify({ r: rev + 1, v: joined });
    if (text.length > 8000) return;
    write['k/' + k] = all['k/' + k] = text;
    changed = true;
  });
  if (changed) rev++;
  if (changed || !all.id) {
    write.id = id;
    write.rev = String(rev);
    props.setProperties(write);
  }
  var data = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('k/') !== 0) return;
    var x = JSON.parse(all[k]);
    if (x.r > since) data[k.slice(2)] = x.v;
  });
  return { ok: true, id: id, rev: rev, data: data };
}

function answer_(x) {
  return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
}

function canon_(v) {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canon_(v[k]); }).join(',') + '}'
    : JSON.stringify(v);
}

/* The same rules as merge() in srs.js. */
function merge_(a, b) {
  if (!a) return b;
  if (!b) return a;
  var ea = a.e || 0, eb = b.e || 0;
  if (ea !== eb) return ea > eb ? a : b;
  var ta = a.t || 0, tb = b.t || 0;
  var out = Object.assign({}, ta !== tb ? (ta > tb ? a : b) : (canon_(a) >= canon_(b) ? a : b));
  if (a.c || b.c) {
    out.c = Object.assign({}, a.c);
    Object.keys(b.c || {}).forEach(function (k) {
      var x = out.c[k], y = b.c[k];
      if (!x || y.u > x.u || (y.u === x.u && canon_(y) > canon_(x))) out.c[k] = y;
    });
  }
  return out;
}
