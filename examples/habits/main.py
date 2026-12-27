"""A habit tracker: one square for each day. Python with FastAPI, and PostgreSQL from DATABASE_URL."""
import os
from datetime import date, timedelta
from html import escape

import psycopg
from fastapi import FastAPI, Form, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse

app = FastAPI(title="Habits")
HABITS = [("Read ten pages", "#e85d75"), ("Walk outside", "#2a9d8f"), ("No screens after ten", "#6c5ce7"), ("Call a friend", "#e9a23b")]
WEEKS = 26


def db():
    return psycopg.connect(os.environ["DATABASE_URL"])


with db() as c:
    c.execute("CREATE TABLE IF NOT EXISTS done (habit int NOT NULL, day date NOT NULL, PRIMARY KEY (habit, day))")


@app.post("/")
def toggle(habit: int = Form()):
    if not 0 <= habit < len(HABITS):
        raise HTTPException(400, "There is no such habit.")
    with db() as c:
        if c.execute("DELETE FROM done WHERE habit = %s AND day = %s", (habit, date.today())).rowcount == 0:
            c.execute("INSERT INTO done VALUES (%s, %s)", (habit, date.today()))
    return RedirectResponse("/", 303)


@app.get("/", response_class=HTMLResponse)
def page():
    today = date.today()
    first = today - timedelta(days=today.weekday(), weeks=WEEKS - 1)
    with db() as c:
        done = set(c.execute("SELECT habit, day FROM done WHERE day >= %s", (first,)).fetchall())
    cards = []
    for i, (name, colour) in enumerate(HABITS):
        squares = "".join(
            f'<rect x="{w * 19}" y="{d * 19}" width="15" height="15" rx="4" fill="{colour if (i, day) in done else "#e9e5dc"}"/>'
            for w in range(WEEKS) for d in range(7) if (day := first + timedelta(weeks=w, days=d)) <= today
        )
        row, day = 0, today if (i, today) in done else today - timedelta(days=1)
        while (i, day) in done:
            row, day = row + 1, day - timedelta(days=1)
        ticked = (i, today) in done
        cards.append(
            f'<article><header><h2>{escape(name)}</h2><p><b style="color:{colour}">{row}</b> days in a row</p></header>'
            f'<svg viewBox="0 0 {WEEKS * 19 - 4} 129" role="img" aria-label="{sum(1 for h, _ in done if h == i)} days in the last {WEEKS} weeks">{squares}</svg>'
            f'<form method="post"><button name="habit" value="{i}" class="{"on" if ticked else ""}">{"Done today" if ticked else "Do it today"}</button></form></article>'
        )
    return f"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Every day a square</title>
<style>*{{box-sizing:border-box}}body{{margin:0;background:#faf7f0;color:#22201c;font:17px/1.5 Lato,system-ui,sans-serif}}main{{max-width:1180px;margin:auto;padding:44px 32px}}h1{{font:500 64px/1 "EB Garamond",Georgia,serif;letter-spacing:-.03em;margin:0 0 30px}}.all{{display:grid;grid-template-columns:1fr 1fr;gap:18px}}article{{background:#fff;border:1px solid #e4dfd3;border-radius:18px;padding:22px 24px}}header{{display:flex;justify-content:space-between;align-items:baseline}}h2{{font-size:21px;margin:0}}p{{margin:0}}p b{{font-size:30px}}svg{{width:100%;margin:12px 0 14px;display:block}}button{{font:inherit;font-weight:700;border:1.5px solid #22201c;background:#fff;color:inherit;border-radius:99px;padding:8px 20px;cursor:pointer}}.on{{background:#22201c;color:#fff}}@media(max-width:800px){{.all{{grid-template-columns:1fr}}h1{{font-size:44px}}}}</style>
<main><h1>Every day a square.</h1><div class="all">{"".join(cards)}</div></main></html>"""
