'use strict';
/**
 * M8 — Relé SMTP LOCAL con inyección de fallos. Escucha en 127.0.0.1:51026 y reenvía ÚNICAMENTE a Mailpit (127.0.0.1:51025).
 * No tiene ruta hacia Internet: el destino está fijado en el código. Reglas por parte local del destinatario:
 *   perm-*       → 550 5.1.1 (rechazo permanente de destinatario) en RCPT
 *   temp-*       → 451 4.7.1 (temporal) en las 2 primeras ocasiones; luego acepta
 *   uncertain-*  → acepta DATA, lo reenvía a Mailpit y CORTA la conexión sin responder (respuesta incierta), solo la primera vez
 *   slow-*       → demora 12 s la respuesta final de DATA
 * Control HTTP en 127.0.0.1:51027:  GET /mode  ·  POST /mode/{normal|auth-fail|drop}  ·  GET /stats  ·  POST /reset
 */
const net = require('net');
const http = require('http');
const path = require('path');
const nodemailer = require(path.resolve(__dirname, '../../apps/api/node_modules/nodemailer'));

const LISTEN = { host: '127.0.0.1', port: 51026 };
const UPSTREAM = { host: '127.0.0.1', port: 51025 }; // fijo: solo Mailpit
let mode = 'normal';
const seen = new Map();
const stats = { connections: 0, accepted: 0, rejectedPerm: 0, rejectedTemp: 0, uncertain: 0, authFail: 0, dropped: 0 };

function local(addr) { return (addr.replace(/^<|>$/g, '').split('@')[0] || '').toLowerCase(); }

const server = net.createServer((sock) => {
  stats.connections++;
  if (mode === 'drop') { stats.dropped++; sock.destroy(); return; }
  let buf = ''; let inData = false; let data = ''; let from = ''; let rcpts = [];
  const send = (s) => { if (!sock.destroyed) sock.write(s + '\r\n'); };
  send('220 m8-fault-proxy ESMTP');
  sock.on('error', () => {});
  sock.on('data', async (chunk) => {
    buf += chunk.toString('binary');
    let idx;
    while ((idx = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
      if (inData) {
        if (line === '.') {
          inData = false;
          const first = rcpts.map(local).find((l) => l.startsWith('uncertain-') || l.startsWith('slow-'));
          const key = rcpts.join(',');
          try {
            if (first && first.startsWith('slow-')) await new Promise((r) => setTimeout(r, 12000));
            const t = nodemailer.createTransport({ host: UPSTREAM.host, port: UPSTREAM.port, secure: false, ignoreTLS: true });
            await t.sendMail({ envelope: { from: from || 'no_reply@m8-test.invalid', to: rcpts }, raw: Buffer.from(data, 'binary') });
          } catch { send('451 4.3.0 upstream error'); continue; }
          if (first && first.startsWith('uncertain-') && !seen.get('u:' + key)) { seen.set('u:' + key, 1); stats.uncertain++; sock.destroy(); return; }
          stats.accepted++; send('250 2.0.0 queued');
        } else data += (line.startsWith('..') ? line.slice(1) : line) + '\r\n';
        continue;
      }
      const up = line.toUpperCase();
      if (up.startsWith('EHLO') || up.startsWith('HELO')) { send('250-m8-fault-proxy'); send('250-AUTH PLAIN LOGIN'); send('250 8BITMIME'); }
      else if (up.startsWith('AUTH')) { if (mode === 'auth-fail') { stats.authFail++; send('535 5.7.8 Authentication failed'); } else if (up.startsWith('AUTH LOGIN') && up.split(' ').length < 3) { send('334 VXNlcm5hbWU6'); } else send('235 2.7.0 ok'); }
      else if (/^[A-Za-z0-9+/=]+$/.test(line) && up.length > 0 && !up.includes(' ') && line.length < 200 && !/^(MAIL|RCPT|DATA|QUIT|RSET|NOOP)/.test(up)) { send(mode === 'auth-fail' ? '535 5.7.8 Authentication failed' : '334 UGFzc3dvcmQ6'); }
      else if (up.startsWith('MAIL FROM')) { from = (line.match(/<([^>]*)>/) || [])[1] || ''; rcpts = []; send('250 2.1.0 ok'); }
      else if (up.startsWith('RCPT TO')) {
        const to = (line.match(/<([^>]*)>/) || [])[1] || ''; const l = local(to);
        if (l.startsWith('perm-')) { stats.rejectedPerm++; send('550 5.1.1 <' + to + '>: Recipient address rejected: User unknown'); }
        else if (l.startsWith('temp-') && (seen.get('t:' + to) || 0) < 2) { seen.set('t:' + to, (seen.get('t:' + to) || 0) + 1); stats.rejectedTemp++; send('451 4.7.1 Temporary failure, try again later'); }
        else { rcpts.push(to); send('250 2.1.5 ok'); }
      }
      else if (up === 'DATA') { if (rcpts.length === 0) send('554 5.5.1 no valid recipients'); else { inData = true; data = ''; send('354 end with <CRLF>.<CRLF>'); } }
      else if (up === 'RSET') { rcpts = []; send('250 ok'); }
      else if (up === 'NOOP') send('250 ok');
      else if (up === 'QUIT') { send('221 bye'); sock.end(); }
      else send('502 5.5.2 not implemented');
    }
  });
});
server.listen(LISTEN.port, LISTEN.host, () => console.log(`m8-fault-proxy SMTP ${LISTEN.host}:${LISTEN.port} → Mailpit ${UPSTREAM.host}:${UPSTREAM.port}`));

http.createServer((req, res) => {
  const m = req.url.match(/^\/mode\/(normal|auth-fail|drop)$/);
  if (req.method === 'POST' && m) { mode = m[1]; }
  if (req.method === 'POST' && req.url === '/reset') { seen.clear(); for (const k of Object.keys(stats)) stats[k] = 0; mode = 'normal'; }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ mode, stats }));
}).listen(51027, '127.0.0.1');
