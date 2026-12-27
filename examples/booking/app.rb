# Appointments for a hairdresser. Ruby with Sinatra, and PostgreSQL from DATABASE_URL.
require "sinatra"
require "pg"
require "date"
set :host_authorization, permitted_hosts: []
TIMES = %w[09:00 10:00 11:00 13:00 14:00 15:00 16:00 17:00].freeze
helpers { def h(text) = Rack::Utils.escape_html(text.to_s) }

def db
  Thread.current[:db] ||= PG.connect(ENV.fetch("DATABASE_URL")).tap do |c|
    c.exec("SET client_min_messages = warning")
    c.exec("CREATE TABLE IF NOT EXISTS visits (id serial PRIMARY KEY, day date NOT NULL, at text NOT NULL, name text NOT NULL, created_at timestamptz DEFAULT now(), UNIQUE (day, at))")
  end
end

get "/" do
  @days = (1..12).map { |n| Date.today + n }.reject { |d| d.sunday? }.first(6)
  @taken = db.exec_params("SELECT to_char(day, 'YYYY-MM-DD') d, at FROM visits WHERE day >= $1", [Date.today]).map { |r| [r["d"], r["at"]] }
  erb :page
end

post "/" do
  day = begin Date.iso8601(params[:slot].to_s[0, 10]) rescue halt(400) end
  at = params[:slot].to_s[11, 5]
  name = params[:name].to_s.strip[0, 60]
  halt 400 unless TIMES.include?(at) && day > Date.today && day < Date.today + 30 && !name.empty?
  # Two people can press the same button. The database lets one of them through.
  done = db.exec_params("INSERT INTO visits (day, at, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [day, at, name]).cmd_tuples == 1
  redirect "/?#{done ? "booked=#{day}+#{at}" : "gone=1"}", 303
end

__END__
@@page
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Studio Nook</title>
<style>*{box-sizing:border-box}body{margin:0;background:#e9e4f5;color:#231942;font:17px/1.5 Montserrat,system-ui,sans-serif}main{max-width:1160px;margin:auto;padding:44px 32px;display:grid;grid-template-columns:360px 1fr;gap:48px}h1{font-size:60px;line-height:1;letter-spacing:-.04em;margin:70px 0 18px}.mark{width:64px;height:64px;border-radius:50% 50% 50% 0;background:#e0457b}form{background:#fff;border-radius:26px;padding:28px}.days{display:grid;grid-template-columns:repeat(6,1fr);gap:10px}.days h2{font-size:15px;margin:0 0 8px;text-align:center;font-weight:600}.days h2 b{display:block;font-size:30px;line-height:1.1}label.t{display:block;margin-bottom:8px}label.t input{position:absolute;opacity:0}label.t span{display:block;text-align:center;border:1.5px solid #b9add9;border-radius:99px;padding:7px 0;font-weight:600;font-size:15px;cursor:pointer}label.t input:checked+span{background:#231942;color:#fff;border-color:#231942}label.t input:focus-visible+span{outline:3px solid #e0457b}label.t input:disabled+span{color:#75698f;text-decoration:line-through;border-style:dashed;background:#f5f2fb}.end{display:flex;gap:12px;margin-top:20px}.end input{flex:1;font:inherit;padding:14px 18px;border-radius:99px;border:1.5px solid #8d80b3}.end button{font:inherit;font-weight:700;background:#c22c62;color:#fff;border:0;border-radius:99px;padding:14px 28px;cursor:pointer}.said{background:#231942;color:#fff;border-radius:16px;padding:14px 18px;font-weight:600}@media(max-width:900px){main{grid-template-columns:1fr}.days{grid-template-columns:repeat(3,1fr)}h1{margin-top:28px}}</style>
<main><section><div class="mark"></div><h1>A good haircut starts on time.</h1><p>Choose a time and write your name. That is all. If something comes up, just call us.</p><% if params[:booked] %><p class="said" role="status">See you on <%= h params[:booked] %>.</p><% elsif params[:gone] %><p class="said" role="status">Somebody was faster. Please choose another time.</p><% end %></section>
<form method="post"><div class="days"><% @days.each do |d| %><div><h2><%= d.strftime("%a") %><b><%= d.day %></b></h2><% TIMES.each do |t| %><label class="t"><input type="radio" name="slot" value="<%= d %> <%= t %>" required <%= "disabled" if @taken.include?([d.to_s, t]) %>><span><%= t %></span></label><% end %></div><% end %></div><div class="end"><input name="name" aria-label="Your name" placeholder="Your name" maxlength="60" required><button>Book it</button></div></form></main></html>
