// A live poll: everybody in the room votes, and all screens move. Node.js with Express, and SQLite at Turso.
import { createClient } from '@libsql/client';
import express from 'express';

const db = createClient({ url: process.env.TURSO_DATABASE_URL ?? 'file:poll.db', authToken: process.env.TURSO_AUTH_TOKEN });
const NAMES = ['Lisbon', 'Kyoto', 'Cape Town', 'Oaxaca'];
await db.batch(['CREATE TABLE IF NOT EXISTS votes (choice INTEGER PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0)', ...NAMES.map((_, i) => ({ sql: 'INSERT OR IGNORE INTO votes VALUES (?, 0)', args: [i] }))], 'write');
const count = async () => (await db.execute('SELECT n FROM votes ORDER BY choice')).rows.map((r) => Number(r.n));
const app = express(); const open = new Set();
app.use(express.urlencoded({ extended: false, limit: '1kb' }));
app.get('/live', async (q, r) => {
  r.set({ 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).write(`data: ${JSON.stringify(await count())}\n\n`);
  open.add(r); q.on('close', () => open.delete(r));
});
app.post('/', async (q, r) => {
  const i = Number(q.body.choice);
  if (!Number.isInteger(i) || i < 0 || i >= NAMES.length) return r.status(400).send('There is no such answer.');
  await db.execute({ sql: 'UPDATE votes SET n = n + 1 WHERE choice = ?', args: [i] });
  const now = JSON.stringify(await count()); for (const o of open) o.write(`data: ${now}\n\n`);
  r.redirect(303, '/');
});
const COLOURS = ['#ff5a36', '#ffc21a', '#19a974', '#3b5bff'];
app.get('/', async (_q, r) => {
  const n = await count(); const all = n.reduce((a, b) => a + b, 0); const share = (x) => (all ? Math.round((x * 100) / all) : 0);
  r.send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Where shall we go?</title>
<style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:18px/1.4 Inter,system-ui,sans-serif}main{max-width:1160px;margin:auto;padding:52px 32px}h1{font-size:88px;line-height:.95;letter-spacing:-.055em;margin:0 0 34px;font-weight:800}form{display:grid;gap:12px}button{position:relative;display:flex;justify-content:space-between;align-items:center;border:0;border-radius:16px;background:#f0f0f2;padding:0 28px;height:92px;font:700 32px/1 Inter,system-ui,sans-serif;letter-spacing:-.03em;color:#111;text-align:left;cursor:pointer;overflow:hidden}button i{position:absolute;inset:0 auto 0 0;transition:width .5s}button span,button b{position:relative}button:focus-visible{outline:4px solid #111}p{font-size:18px;color:#444;margin:24px 0 0}@media(max-width:700px){h1{font-size:50px}button{height:72px;font-size:23px}}@media(prefers-reduced-motion:reduce){button i{transition:none}}</style>
<main><h1>Where shall we go<br>in spring?</h1><form method="post">${NAMES.map((x, i) => `<button name="choice" value="${i}"><i style="width:${share(n[i])}%;background:${COLOURS[i]}55"></i><span>${x}</span><b>${share(n[i])}%</b></button>`).join('')}</form><p><b id="all">${all}</b> votes. This page moves while people vote.</p></main>
<script>new EventSource('/live').onmessage=(e)=>{const n=JSON.parse(e.data),a=n.reduce((x,y)=>x+y,0);all.textContent=a;document.querySelectorAll('button').forEach((b,i)=>{const s=a?Math.round(n[i]*100/a):0;b.querySelector('i').style.width=s+'%';b.querySelector('b').textContent=s+'%'})}</script></html>`);
});
app.listen(process.env.PORT ?? 8080);
