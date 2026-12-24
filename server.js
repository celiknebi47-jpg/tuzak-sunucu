const http = require('http');
const { WebSocketServer } = require('ws');

const web = http.createServer((q, s) => s.end('TUZAK sunucusu calisiyor'));
const wss = new WebSocketServer({ server: web, maxPayload: 1024 });
const odalar = new Map();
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
    if (!oda) {
      const ad = String(m.oda || '').slice(0, 30);
      if (!ad) return;
      const liste = odalar.get(ad) || [];
      if (m.t === 'kur' && liste.length) return yolla(ws, { t: 'hata', m: 'Bu oda adı dolu.' });
      if (m.t === 'katil' && liste.length !== 1) return yolla(ws, { t: 'hata', m: liste.length ? 'Oda dolu.' : 'Oda bulunamadı.' });
      if (m.t !== 'kur' && m.t !== 'katil') return;
      oda = ad;
      liste.push(ws);
      odalar.set(ad, liste);
      if (liste.length === 2) liste.forEach((c, i) => yolla(c, { t: 'hazir', kurucu: i === 0 }));
      return;
    }
    for (const c of odalar.get(oda) || []) if (c !== ws) yolla(c, m);
  });
  ws.on('close', () => {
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

web.listen(process.env.PORT || 8765);
