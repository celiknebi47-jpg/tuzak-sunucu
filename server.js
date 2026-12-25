// Oda sunucusu: aynı oda adındaki iki oyuncunun mesajlarını birbirine iletir.
const http = require('http');
const { WebSocketServer } = require('ws');

const web = http.createServer((q, s) => s.end('TUZAK sunucusu calisiyor'));
const wss = new WebSocketServer({ server: web, maxPayload: 4096 });
const odalar = new Map();
// Kalıcı kayıt: Upstash değişkenleri yoksa yalnızca bellekte tutulur.
const { UPSTASH_REDIS_REST_URL: URL_, UPSTASH_REDIS_REST_TOKEN: TOKEN, ADMIN_SIFRE = '' } = process.env;
let kayit = { engel: {}, duyuru: '', surum: 0, link: '', reklam: '', bakim: false, giris: 0, olum: 0, bitir: 0, bolumler: {}, cuzdan: {}, ayar: { zincir: 220, atla: 50 }, yoneticiler: {}, gecmis: [] };
const log = [];
const yazLog = (m) => { log.unshift(new Date().toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul' }) + '  ' + m); log.length = Math.min(log.length, 60); };
let kirli = false;
setInterval(() => { if (kirli) { kirli = false; kaydet(); } }, 60000);
const crypto = require('crypto');
const ozet = (sifre, tuz) => crypto.scryptSync(sifre, tuz, 32).toString('hex');
const IZIN = { engelle: 'oyuncu', kaldir: 'oyuncu', mesaj: 'oyuncu', duyuru: 'duyuru', guncelle: 'duyuru', reklam: 'duyuru', bolum: 'bolum', odul: 'odul', bakim: 'ayar', ayar: 'ayar' };
const ALAN = ['cukur', 'coken', 'diken', 'testere', 'tavan', 'sahte', 'sahte_bayrak', 'gokten'];
const sayi = (x, alt, ust) => Math.min(ust, Math.max(alt, Math.round(Number(x)) || 0));
const cuzdan = (id) => (Object.hasOwn(kayit.cuzdan, id) ? kayit.cuzdan[id] : { coin: 0, vip: 0 });
function temizBolum(b) {
  if (b.gizli) return { gizli: true };
  const c = { ad: String(b.ad || 'Özel').slice(0, 30), boy: sayi(b.boy, 1300, 9000) };
  c.kapi = sayi(b.kapi, 400, c.boy - 60);
  for (const a of ALAN) c[a] = (Array.isArray(b[a]) ? b[a] : []).slice(0, 20).map((x) => sayi(x, 300, c.boy - 200));
  c.duvar = !!b.duvar;
  return c;
}
function girisYap(m) {
  const ad = String(m.ad || 'ana').slice(0, 16);
  const sifre = String(m.sifre || '').slice(0, 100);
  if (ad === 'ana') return ADMIN_SIFRE.length >= 8 && sifre === ADMIN_SIFRE ? { ad, ana: true } : null;
  if (!Object.hasOwn(kayit.yoneticiler, ad)) return null;
  const y = kayit.yoneticiler[ad];
  return ozet(sifre, y.tuz) === y.hash ? { ad, ana: false } : null;
}
function yetkili(a, komut) {
  if (a.ana) return true;
  const y = Object.hasOwn(kayit.yoneticiler, a.ad) && kayit.yoneticiler[a.ad];
  return !!y && y.izin.includes(IZIN[komut]);
}
const paket = (id, ek) => ({ t: 'bilgi', duyuru: kayit.duyuru, surum: kayit.surum, link: kayit.link, reklam: kayit.reklam, bakim: kayit.bakim, engelli: Object.hasOwn(kayit.engel, id), bolumler: kayit.bolumler, ayar: kayit.ayar, cuzdan: cuzdan(id), online: new Set([...oyuncular.values()].map((o) => o.id)).size, ...ek });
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
    if (m.t === 'atla') {
      const o = oyuncular.get(ws);
      if (!o) return;
      const c = cuzdan(o.id);
      const tamam = c.coin >= kayit.ayar.atla;
      if (tamam) { kayit.cuzdan[o.id] = { ...c, coin: c.coin - kayit.ayar.atla }; kirli = true; }
      return yolla(ws, paket(o.id, { atlandi: tamam }));
    }
    if (m.t === 'olay') {
      const o = oyuncular.get(ws);
      if (o && ['olum', 'bitir'].includes(m.tur) && Date.now() - (o.son || 0) > 400) {
        o.son = Date.now();
        o.bolum = Number(m.bolum) || 0;
        o[m.tur] = (o[m.tur] || 0) + 1;
        kayit[m.tur]++;
        kirli = true;
      }
      return;
    }
    if (m.t === 'giris') {
      const id = String(m.id || '').slice(0, 40);
      if (!id) return;
      const ad = String(m.ad || 'Oyuncu').slice(0, 16);
      if (!oyuncular.has(ws)) { kayit.giris++; kirli = true; yazLog('Giriş: ' + ad); }
      oyuncular.set(ws, { ...oyuncular.get(ws), id, ad });
      return yolla(ws, paket(id));
    }
    if (m.t === 'admin') {
      const kim = hatali < 5 && girisYap(m);
      if (!kim) {
        hatali++;
        yolla(ws, { t: 'hata', m: 'Şifre yanlış ya da çok fazla deneme.' });
        return ws.close();
      }
      if (!ws.admin) yazLog('Admin girişi: ' + kim.ad);
      ws.admin = kim;
    }
    if (ws.admin) {
      if (IZIN[m.t] && !yetkili(ws.admin, m.t)) return yolla(ws, { t: 'uyari', m: 'Bu işlem için yetkin yok.' });
      if (!ws.admin.ana && !Object.hasOwn(kayit.yoneticiler, ws.admin.ad)) return ws.close();
      const id = String(m.id || '').slice(0, 40);
      if (m.t === 'bolum') {
        const no = sayi(m.no, 1, 150);
        if (m.sil) delete kayit.bolumler[no];
        else kayit.bolumler[no] = temizBolum(m.b || {});
      }
      if (m.t === 'odul' && id) {
        const c = cuzdan(id);
        kayit.cuzdan[id] = { coin: sayi(c.coin + Number(m.coin || 0), 0, 1000000), vip: m.vipGun !== undefined ? (m.vipGun > 0 ? Date.now() + sayi(m.vipGun, 1, 365) * 864e5 : 0) : c.vip };
      }
      if (m.t === 'ayar') kayit.ayar = { zincir: sayi(m.zincir, 120, 500), atla: sayi(m.atla, 1, 10000) };
      if (ws.admin.ana && m.t === 'yonetici') {
        const ad = String(m.ad || '').slice(0, 16);
        if (m.sil) delete kayit.yoneticiler[ad];
        else if (/^[a-z0-9_]{3,16}$/i.test(ad) && ad !== 'ana' && String(m.sifre || '').length >= 8) {
          const tuz = crypto.randomBytes(16).toString('hex');
          kayit.yoneticiler[ad] = { tuz, hash: ozet(String(m.sifre), tuz), izin: (Array.isArray(m.izin) ? m.izin : []).filter((i) => Object.values(IZIN).includes(i)) };
        } else return yolla(ws, { t: 'uyari', m: 'Ad en az 3 harf/rakam, şifre en az 8 karakter olmalı.' });
      }
      if (m.t === 'engelle' && id) kayit.engel[id] = String(m.ad || '?').slice(0, 16);
      if (m.t === 'kaldir') delete kayit.engel[id];
      if (m.t === 'duyuru') kayit.duyuru = String(m.m || '').slice(0, 200);
      if (m.t === 'guncelle') {
        kayit.surum = Number(m.surum) || 0;
        kayit.link = String(m.link || '').slice(0, 300);
      }
      if (m.t === 'reklam') kayit.reklam = String(m.m || '').slice(0, 300);
      if (m.t === 'bakim') kayit.bakim = !!m.acik;
      if (m.t === 'mesaj') {
        for (const [c, o] of oyuncular) if (o.id === id) yolla(c, paket(id, { mesaj: String(m.m || '').slice(0, 200) }));
        yazLog('Mesaj gönderildi');
      }
      if (['engelle', 'kaldir', 'duyuru', 'guncelle', 'reklam', 'bakim', 'bolum', 'odul', 'ayar', 'yonetici'].includes(m.t)) {
        kayit.gecmis.unshift(new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) + '  ' + ws.admin.ad + ': ' + m.t);
        kayit.gecmis.length = Math.min(kayit.gecmis.length, 100);
        yazLog('Admin işlemi: ' + m.t);
        kaydet();
        for (const [c, o] of oyuncular) yolla(c, paket(o.id));
      }
      const odaAdi = (id) => [...odalar].find(([, l]) => l.some((c) => c.kimlik === id))?.[0] || '';
      return yolla(ws, {
        t: 'durum', ...kayit, cuzdan: undefined, yoneticiler: ws.admin.ana ? Object.fromEntries(Object.entries(kayit.yoneticiler).map(([a, y]) => [a, y.izin])) : {}, ana: ws.admin.ana, kalici: !!URL_, log, odalar: [...odalar].map(([ad, l]) => ad + ' (' + l.length + '/2)'),
        oyuncular: [...oyuncular.values()].slice(0, 100).map((o) => ({ ...o, oda: odaAdi(o.id), ...cuzdan(o.id) })),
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
      if (kayit.bakim) return yolla(ws, { t: 'hata', m: 'Online mod bakımda.' });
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
