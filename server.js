// Oda sunucusu: aynı oda adındaki iki oyuncunun mesajlarını birbirine iletir.
const http = require('http');
const { WebSocketServer } = require('ws');

const web = http.createServer((q, s) => s.end('TUZAK sunucusu calisiyor'));
const wss = new WebSocketServer({ server: web, maxPayload: 1024 });
const odalar = new Map();
// Kalıcı kayıt: Upstash değişkenleri yoksa yalnızca bellekte tutulur.
const { UPSTASH_REDIS_REST_URL: URL_, UPSTASH_REDIS_REST_TOKEN: TOKEN, ADMIN_SIFRE = '' } = process.env;
let kayit = { engel: {}, duyuru: '', surum: 0, link: '' };
const redis = async (komut) => {
  if (!URL_) return null;
  const c = await fetch(URL_, { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(komut) });
  if (!c.ok) throw new Error('veritabani ' + c.status);
  return (await c.json()).result;
};
const kaydet = () => redis(['SET', 'tuzak', JSON.stringify(kayit)]).catch((e) => console.log(e.message));
const oyuncular = new Map(); // ws -> {id, ad}
let hatali = 0;
setInterval(() => (hatali = 0), 60000);
const yolla = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

wss.on('connection', (ws) => {
  let oda = null;
  ws.canli = true;
  ws.on('pong', () => (ws.canli = true));
  ws.on('error', () => {});
  ws.on('message', (veri) => {
    let m;
    try { m = JSON.parse(veri); } catch { return; }
    if (!m) return;
    const bilgi = { t: 'bilgi', duyuru: kayit.duyuru, surum: kayit.surum, link: kayit.link };
    if (m.t === 'giris') {
      const id = String(m.id || '').slice(0, 40);
      if (!id) return;
      oyuncular.set(ws, { id, ad: String(m.ad || 'Oyuncu').slice(0, 16) });
      return yolla(ws, { ...bilgi, engelli: Object.hasOwn(kayit.engel, id) });
    }
    if (m.t === 'admin') {
      if (hatali >= 5 || ADMIN_SIFRE.length < 8 || m.sifre !== ADMIN_SIFRE) {
        hatali++;
        yolla(ws, { t: 'hata', m: 'Şifre yanlış ya da çok fazla deneme.' });
        return ws.close();
      }
      ws.admin = true;
    }
    if (ws.admin) {
      const id = String(m.id || '').slice(0, 40);
      if (m.t === 'engelle' && id) kayit.engel[id] = String(m.ad || '?').slice(0, 16);
      if (m.t === 'kaldir') delete kayit.engel[id];
      if (m.t === 'duyuru') kayit.duyuru = String(m.m || '').slice(0, 200);
      if (m.t === 'guncelle') {
        kayit.surum = Number(m.surum) || 0;
        kayit.link = String(m.link || '').slice(0, 300);
      }
      if (['engelle', 'kaldir', 'duyuru', 'guncelle'].includes(m.t)) {
        kaydet();
        for (const [c, o] of oyuncular) yolla(c, { t: 'bilgi', duyuru: kayit.duyuru, surum: kayit.surum, link: kayit.link, engelli: Object.hasOwn(kayit.engel, o.id) });
      }
      const odaAdi = (id) => [...odalar].find(([, l]) => l.some((c) => c.kimlik === id))?.[0] || '';
      return yolla(ws, {
        t: 'durum', ...kayit, kalici: !!URL_,
        oyuncular: [...oyuncular.values()].slice(0, 100).map((o) => ({ ...o, oda: odaAdi(o.id) })),
      });
    }
    if (!oda) {
      const ad = String(m.oda || '').slice(0, 30);
      if (!ad) return;
      const liste = odalar.get(ad) || [];
      if (m.t === 'kur' && liste.length) return yolla(ws, { t: 'hata', m: 'Bu oda adı dolu.' });
      if (m.t === 'katil' && liste.length !== 1) return yolla(ws, { t: 'hata', m: liste.length ? 'Oda dolu.' : 'Oda bulunamadı.' });
      if (m.t !== 'kur' && m.t !== 'katil') return;
      ws.kimlik = String(m.id || '').slice(0, 40);
      if (!ws.kimlik || Object.hasOwn(kayit.engel, ws.kimlik)) return yolla(ws, { t: 'hata', m: 'Online oyuna girişin engellendi.' });
      oda = ad;
      liste.push(ws);
      odalar.set(ad, liste);
      if (liste.length === 2) liste.forEach((c, i) => yolla(c, { t: 'hazir', kurucu: i === 0 }));
      return;
    }
    for (const c of odalar.get(oda) || []) if (c !== ws) yolla(c, m);
  });
  ws.on('close', () => {
    oyuncular.delete(ws);
    if (!oda) return;
    const liste = odalar.get(oda) || [];
    odalar.delete(oda);
    for (const c of liste) if (c !== ws) { yolla(c, { t: 'koptu' }); c.close(); }
  });
});

setInterval(() => wss.clients.forEach((c) => {
  if (!c.canli) return c.terminate();
  c.canli = false;
  c.ping();
}), 20000);

redis(['GET', 'tuzak'])
  .then((k) => k && (kayit = { ...kayit, ...JSON.parse(k) }))
  .then(() => web.listen(process.env.PORT || 8765))
  .catch((e) => { console.log(e.message); process.exit(1); });
