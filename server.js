const http = require('node:http');
const crypto = require('node:crypto');

const { DEMO_LOGIN, PORT = 3000 } = process.env;
const sessions = new Map(); // session id -> customer id, kept on the server

// Made-up test data. It resets on every restart.
const customers = {
  fiona: { name: 'Fiona Familiar', email: 'fiona@example.com', miles: 85000, trip: null },
  theo: { name: 'Theo Traveler', email: 'theo@example.com', miles: 120000,
          trip: { route: 'Chicago to Tokyo', date: '30 Dec 2026' } },
  nina: { name: 'Nina New', email: 'nina@example.com', miles: 0, trip: null },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, body) => `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Bluefinch Air</title><style>
body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f2f6f8;color:#14232e}
nav{background:#0d4f6c;padding:14px 20px;display:flex;gap:18px;flex-wrap:wrap}
nav a{color:#fff}main{max-width:640px;margin:24px auto;padding:0 20px}
button,input{font:inherit;padding:8px 14px}</style></head><body>
<nav><a href="/">Bluefinch Air</a><a href="/trips">My trips</a><a href="/checkin">Check-in</a>
<a href="/miles">Miles</a><a href="/profile">Profile</a></nav>
<main><h1>${title}</h1>${body}</main></body></html>`;

function send(res, status, title, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page(title, body));
}
function redirect(res, to, cookie) {
  res.writeHead(303, cookie ? { Location: to, 'Set-Cookie': cookie } : { Location: to });
  res.end();
}
const trip = (c) => c.trip ? `<p>${c.trip.route}, ${c.trip.date}</p>` : '<p>No trips booked.</p>';

const views = {
  '/trips': (c) => ['My trips', trip(c)],
  '/checkin': (c) => ['Check-in', c.trip ? `${trip(c)}<p>Check-in opens before departure.</p>` : '<p>Nothing to check in for.</p>'],
  '/miles': (c) => ['Miles', `<p>Balance: ${c.miles.toLocaleString('en-US')} miles</p>
    <form method="post" action="/miles/redeem"><button>Redeem 10,000 miles</button></form>`],
  '/profile': (c) => ['Profile', `<p>Email: ${esc(c.email)}</p><form method="post" action="/profile/email">
    <label>New email <input type="email" name="email" required></label> <button>Change email</button></form>`],
};

async function readForm(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10000) throw new Error('Body too large');
  }
  return new URLSearchParams(body);
}

async function handle(req, res) {
  const path = req.url.split('?')[0];
  const sid = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
  const userId = sessions.get(sid);
  const customer = customers[userId];
  // Railway terminates HTTPS in front of the app and sets this header.
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const flags = `; HttpOnly; SameSite=Lax; Path=/${secure}`;

  if (req.method === 'GET' && path === '/') {
    let body = customer
      ? `<p>Signed in as ${customer.name}.</p><form method="post" action="/logout"><button>Sign out</button></form>`
      : '<p>Sign-in is coming soon.</p>';
    // Temporary test switcher. Delete it when DaVinci sign-in works.
    if (!customer && DEMO_LOGIN === 'true') {
      body = '<p>Choose a test customer:</p><form method="post" action="/demo-login">' +
        Object.entries(customers).map(([id, c]) => `<button name="id" value="${id}">${c.name}</button> `).join('') +
        '</form>';
    }
    return send(res, 200, 'Welcome', body);
  }
  if (req.method === 'GET' && Object.hasOwn(views, path)) {
    if (!customer) return redirect(res, '/');
    return send(res, 200, ...views[path](customer));
  }
  if (req.method === 'POST' && path === '/demo-login') {
    const id = (await readForm(req)).get('id');
    if (DEMO_LOGIN !== 'true' || !Object.hasOwn(customers, id)) return send(res, 404, 'Not found', '');
    sessions.delete(sid);
    const newSid = crypto.randomBytes(32).toString('hex');
    sessions.set(newSid, id);
    return redirect(res, '/trips', `sid=${newSid}${flags}`);
  }
  if (req.method === 'POST' && path === '/logout') {
    sessions.delete(sid);
    return redirect(res, '/', `sid=; Max-Age=0${flags}`);
  }
  // Refused until step-up (exercise 6) exists. Never open these without fresh proof.
  if (req.method === 'POST' && (path === '/miles/redeem' || path === '/profile/email')) {
    if (!customer) return redirect(res, '/');
    return send(res, 403, 'Extra check needed', '<p>This action needs fresh proof, which is not set up yet.</p>');
  }
  send(res, 404, 'Not found', '<p>That page does not exist.</p>');
}

http.createServer((req, res) => handle(req, res).catch(() => { res.statusCode = 400; res.end(); }))
  .listen(PORT, () => console.log(`Listening on ${PORT}`));
