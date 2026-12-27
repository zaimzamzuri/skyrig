// Invoices for a one-person business. ASP.NET Core, and PostgreSQL from the connection string DefaultConnection.
using System.Globalization;
using System.Net;
using System.Text;
using Npgsql;

var app = WebApplication.CreateBuilder(args).Build();
await using var db = NpgsqlDataSource.Create(app.Configuration.GetConnectionString("DefaultConnection") ?? throw new Exception("There is no database."));
await using (var make = db.CreateCommand("CREATE TABLE IF NOT EXISTS invoices (id serial PRIMARY KEY, client text NOT NULL, work text NOT NULL, cents int NOT NULL CHECK (cents > 0), due date NOT NULL, paid boolean NOT NULL DEFAULT false)")) await make.ExecuteNonQueryAsync();
static string H(string s) => WebUtility.HtmlEncode(s);
static string Money(long c) => (c / 100m).ToString("C0", CultureInfo.GetCultureInfo("en-IE"));

app.MapPost("/", async (HttpRequest q) => {
    var f = await q.ReadFormAsync();
    if (!decimal.TryParse(f["amount"], NumberStyles.Number, CultureInfo.InvariantCulture, out var amount) || amount is < 1 or > 1_000_000 || string.IsNullOrWhiteSpace(f["client"]) || string.IsNullOrWhiteSpace(f["work"])) return Results.BadRequest("Something is missing.");
    await using var add = db.CreateCommand("INSERT INTO invoices (client, work, cents, due) VALUES ($1, $2, $3, current_date + 14)");
    add.Parameters.AddWithValue(f["client"].ToString()); add.Parameters.AddWithValue(f["work"].ToString()); add.Parameters.AddWithValue((int)(amount * 100));
    await add.ExecuteNonQueryAsync();
    return Results.Redirect("/");
}).DisableAntiforgery();
app.MapPost("/paid/{id:int}", async (int id) => {
    await using var set = db.CreateCommand("UPDATE invoices SET paid = NOT paid WHERE id = $1"); set.Parameters.AddWithValue(id); await set.ExecuteNonQueryAsync();
    return Results.Redirect("/");
}).DisableAntiforgery();
app.MapGet("/", async () => {
    long open = 0, paid = 0; var rows = new StringBuilder();
    await using var all = db.CreateCommand("SELECT id, client, work, cents, due, paid FROM invoices ORDER BY paid, due, id DESC LIMIT 50");
    await using var r = await all.ExecuteReaderAsync();
    while (await r.ReadAsync()) {
        var (cents, done) = (r.GetInt32(3), r.GetBoolean(5)); if (done) paid += cents; else open += cents;
        rows.Append($"<tr{(done ? " class=done" : "")}><td class=n>{r.GetInt32(0):0000}<td><b>{H(r.GetString(1))}</b><br>{H(r.GetString(2))}<td>{r.GetDateTime(4):d MMM}<td class=m>{Money(cents)}<td><form method=post action=/paid/{r.GetInt32(0)}><button>{(done ? "Paid" : "Mark paid")}</button></form>");
    }
    return Results.Content($$$"""
        <!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ledger</title>
        <style>*{box-sizing:border-box}body{margin:0;background:#dfe9f3;color:#0c2136;font:16px/1.5 "Open Sans",system-ui,sans-serif}main{max-width:1160px;margin:auto;padding:40px 32px;display:grid;grid-template-columns:330px 1fr;gap:28px;align-items:start}h1{font-size:22px;margin:0 0 26px}.sum{background:#0b3a67;color:#fff;border-radius:18px;padding:28px}.sum p{margin:0;opacity:.85}.sum strong{display:block;font-size:62px;line-height:1.1;letter-spacing:-.04em;margin-bottom:22px}.sum strong+p+strong{font-size:32px;margin:0;color:#a8e6c1}.box{background:#fff;border-radius:18px;padding:12px 26px 26px}table{width:100%;border-collapse:collapse}td{padding:15px 8px;border-bottom:1px solid #d9e2ea}.n{color:#54687a;font-variant-numeric:tabular-nums}.m{text-align:right;font-weight:700;font-size:19px;font-variant-numeric:tabular-nums}td:last-child{text-align:right;width:130px}button{font:inherit;font-weight:600;border:1px solid #0b3a67;border-radius:8px;background:#fff;color:#0b3a67;padding:7px 14px;cursor:pointer}.done{color:#54687a}.done button{background:#d8f3e2;border-color:#d8f3e2;color:#0c5a33}.new{display:grid;grid-template-columns:1fr 1.4fr 110px auto;gap:10px;margin-top:22px}input{font:inherit;border:1px solid #8da2b5;border-radius:8px;padding:10px 12px;min-width:0}.new button{background:#0b3a67;color:#fff}@media(max-width:900px){main,.new{grid-template-columns:1fr}}</style>
        <main><section class="sum"><h1>Ledger</h1><p>Still to come</p><strong>{{{Money(open)}}}</strong><p>Paid</p><strong>{{{Money(paid)}}}</strong></section><section class="box"><table>{{{rows}}}</table>
        <form class="new" method="post"><input name="client" aria-label="Client" placeholder="Client" required><input name="work" aria-label="Work" placeholder="What did you do?" required><input name="amount" aria-label="Amount in euro" type="number" min="1" placeholder="€" required><button>Add</button></form></section></main></html>
        """, "text/html; charset=utf-8");
});
app.Run();
