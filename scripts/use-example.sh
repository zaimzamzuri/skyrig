#!/bin/bash
# Uses a running example like a visitor, so that its data has to go through the database, and then takes its picture.
set -euo pipefail
id="$1"; at=http://127.0.0.1:8080; out="${2:-$id.png}"
post() { curl -fsS -o /dev/null "$@" "$at/"; }
pg() { docker exec -i db psql -q -U postgres app; }
case "$id" in
  shop) post -d 'coffee=1&bags=3&email=a@example.com'; post -d 'coffee=3&bags=2&email=b@example.com'; look='5 bags sent so far' ;;
  booking) for x in 2:09:00 2:10:00 3:14:00 3:15:00 4:11:00 5:09:00 5:16:00 6:13:00; do post --data-urlencode "slot=$(date -d "+${x%%:*} day" +%F) ${x#*:}" -d 'name=Try' || true; done; look='disabled' ;;
  links) for u in https://example.com/spring-menu https://example.com/tickets/open-air-cinema https://example.com/map/how-to-find-us https://example.com/newsletter/december https://example.com/jobs/baker; do post --data-urlencode "target=$u"; done
    n=0; for c in $(curl -fsS "$at/" | grep -oE 'href="/[a-z0-9]{5}"' | cut -d/ -f2 | tr -d '"'); do n=$((n + 7)); for i in $(seq $((n + n % 5))); do curl -fsS -o /dev/null "$at/$c" || true; done; done; look='spring-menu' ;;
  poll) for x in 1 1 1 1 1 1 1 1 1 0 0 0 0 0 0 3 3 3 3 2 2; do post -d "choice=$x"; done; look='<b id="all">21</b>' ;;
  invoices) for x in 'Bakery Lindgren:New menu and signs:1450' 'Tidewater Yoga:Website:2800' 'Museum of Small Things:Poster for spring:960' 'Otto & Sons:Logo:1200' 'Café Nord:Photographs:640'; do IFS=: read -r a b c <<< "$x"; post --data-urlencode "client=$a" --data-urlencode "work=$b" -d "amount=$c"; done
    curl -fsS -o /dev/null -X POST "$at/paid/2"; curl -fsS -o /dev/null -X POST "$at/paid/5"; look='Otto &amp; Sons' ;;
  colours) curl -fsS "$at/api/e4572e" | grep -q '"contrast"'; look='Nine shades' ;;
  habits) pg <<< "INSERT INTO done SELECT h, current_date - d FROM generate_series(0, 3) h, generate_series(1, 180) d WHERE d <= (ARRAY[12, 5, 3, 1])[h + 1] OR ((d * 7919 + h * 104729) % 100) < (ARRAY[78, 62, 48, 22])[h + 1] ON CONFLICT DO NOTHING"; post -d habit=0; look='Done today' ;;
  guestbook) while IFS='|' read -r a b; do post --data-urlencode "name=$a" --data-urlencode "wish=$b"; done <<'W'
Aunt Rosa|May your kitchen always be too small for all your guests.
Theo|You two make even a rainy bus stop look good.
Mina and Paul|We still owe you a tent. We are not sorry about the tent.
Grandpa|Sixty years, and she still hides my glasses. I wish you the same.
Lea|Best band, best cake, best people. In that order.
Jonas|To the next hundred Sundays!
The neighbours|The music was wonderful. We were awake anyway.
W
    look='Grandpa' ;;
  portfolio) look='Landscapes' ;;
esac
page="$(curl -fsS "$at/")"; grep -qF -- "$look" <<< "$page" || { echo "It works, but does not show: $look" >&2; exit 1; }
google-chrome --headless=new --no-sandbox --hide-scrollbars --force-device-scale-factor=2 --window-size=1280,800 --timeout=6000 --screenshot="$out" "$at/" > /dev/null 2>&1; ls -l "$out"
