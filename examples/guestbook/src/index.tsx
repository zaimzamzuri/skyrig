// A guestbook for a wedding. TypeScript with Hono, at Cloudflare alone, with its SQLite database D1.
import { Hono } from 'hono';

interface Env { DB: { prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown> }; all<T>(): Promise<{ results: T[] }> } } }
const app = new Hono<{ Bindings: Env }>();
const CSS = `*{box-sizing:border-box}body{margin:0;background:#f3d9cf;color:#4a1526;font:18px/1.5 "EB Garamond",Georgia,serif}main{max-width:1180px;margin:auto;padding:46px 32px}h1{font:500 104px/.9 "Playfair Display","EB Garamond",Georgia,serif;letter-spacing:-.04em;margin:0;text-align:center}h1 i{font-weight:400}.when{text-align:center;font-size:23px;margin:18px 0 34px}form{display:flex;gap:10px;margin:0 auto 34px;max-width:820px}input{font:inherit;border:0;border-bottom:2px solid #4a1526;background:none;padding:10px 6px;color:inherit;min-width:0}input::placeholder{color:#7a3b4d}input[name=wish]{flex:1}button{font:inherit;font-weight:600;background:#4a1526;color:#fff;border:0;border-radius:99px;padding:10px 26px;cursor:pointer}ul{list-style:none;margin:0;padding:0;columns:3;column-gap:16px}li{break-inside:avoid;background:#fffaf6;padding:20px 22px;margin-bottom:16px;border-radius:4px;font-size:21px;line-height:1.35}li b{display:block;font-size:17px;margin-top:8px;color:#a1304f}@media(max-width:800px){h1{font-size:58px}ul{columns:1}form{flex-wrap:wrap}}`;
app.post('/', async (c) => {
  const f = await c.req.formData(); const [name, wish] = ['name', 'wish'].map((k) => String(f.get(k) ?? '').trim().slice(0, 240));
  if (!name || !wish) return c.text('Please write your name and a wish.', 400);
  await c.env.DB.prepare('INSERT INTO wishes (name, wish) VALUES (?, ?)').bind(name, wish).run();
  return c.redirect('/', 303);
});
app.get('/', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT name, wish FROM wishes ORDER BY id DESC LIMIT 60').all<{ name: string; wish: string }>();
  return c.html(<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /><title>Noor and Elias</title><style dangerouslySetInnerHTML={{ __html: CSS }} /></head><body><main>
    <h1>Noor <i>&amp;</i> Elias</h1><p class="when">Thank you for dancing with us. Leave us a line.</p>
    <form method="post"><input name="name" aria-label="Your name" placeholder="Your name" maxlength={60} required /><input name="wish" aria-label="Your wish" placeholder="Your wish" maxlength={240} required /><button>Sign</button></form>
    <ul>{results.map((x) => <li>{x.wish}<b>{x.name}</b></li>)}</ul></main></body></html>);
});
export default app;
