<?php
// A coffee shop with orders. Skyrig gives it the database in DB_HOST and so on, and it makes its own tables.
$env = fn(string $k, string $or = '') => getenv($k) ?: $or;
$ca = $env('MYSQL_ATTR_SSL_CA');
$db = new PDO("mysql:host={$env('DB_HOST', '127.0.0.1')};port={$env('DB_PORT', '3306')};dbname={$env('DB_DATABASE', 'app')};charset=utf8mb4", $env('DB_USERNAME', 'root'), $env('DB_PASSWORD'),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC] + ($ca ? [PDO::MYSQL_ATTR_SSL_CA => $ca] : []));
$db->exec('CREATE TABLE IF NOT EXISTS coffees (id INT PRIMARY KEY, name VARCHAR(60), origin VARCHAR(60), taste VARCHAR(120), cents INT, tone CHAR(7), ink CHAR(7))');
$db->exec('CREATE TABLE IF NOT EXISTS orders (id INT AUTO_INCREMENT PRIMARY KEY, coffee_id INT NOT NULL, bags INT NOT NULL, email VARCHAR(190) NOT NULL, cents INT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
$add = $db->prepare('INSERT IGNORE INTO coffees VALUES (?,?,?,?,?,?,?)');
foreach ([[1, 'Morning Ferry', 'Ethiopia, washed', 'Peach, jasmine, black tea', 1650, '#f2b84b', '#2a1a0a'], [2, 'Slow Sunday', 'Colombia, honey', 'Caramel, red apple, cocoa', 1500, '#c8553d', '#fff5e9'], [3, 'Night Shift', 'Sumatra, wet hulled', 'Dark chocolate, cedar, spice', 1450, '#1f3a3d', '#f3e9d8'], [4, 'Decaf, Honestly', 'Mexico, water process', 'Hazelnut, brown sugar', 1550, '#8fb09a', '#14231a']] as $c) $add->execute($c);
$coffees = $db->query('SELECT * FROM coffees ORDER BY id')->fetchAll();
$e = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES);
$money = fn(int $c) => '$' . number_format($c / 100, 2);
$said = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $one = current(array_filter($coffees, fn($c) => $c['id'] == ($_POST['coffee'] ?? 0)));
    $bags = max(1, min(20, (int) ($_POST['bags'] ?? 1)));
    $email = filter_var($_POST['email'] ?? '', FILTER_VALIDATE_EMAIL);
    // The price comes from the shop, never from the form.
    if ($one && $email) { $db->prepare('INSERT INTO orders (coffee_id, bags, email, cents) VALUES (?,?,?,?)')->execute([$one['id'], $bags, $email, $one['cents'] * $bags]); header('Location: /?thanks=' . $db->lastInsertId(), true, 303); exit; }
    $said = 'Please check your email address.';
}
if (isset($_GET['thanks'])) $said = 'Thank you! Order ' . (int) $_GET['thanks'] . ' is in. We roast on Tuesday.';
$sold = (int) $db->query('SELECT COALESCE(SUM(bags),0) FROM orders')->fetchColumn();
?><!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Fernweh Coffee</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f7efe2;color:#2a1a0a;font:17px/1.5 Lato,system-ui,sans-serif}main,header{max-width:1120px;margin:auto;padding:0 32px}header{display:flex;justify-content:space-between;padding-top:26px;font-weight:700}h1{font:700 76px/1 "Playfair Display","EB Garamond",Georgia,serif;letter-spacing:-.02em;margin:30px 0 12px;max-width:11em}.lead{font-size:20px;max-width:34em;margin:0 0 28px}.shelf{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}.bag{border-radius:14px 14px 6px 6px;padding:22px 20px 20px;min-height:270px;display:flex;flex-direction:column;position:relative}.bag:before{content:"";position:absolute;inset:0 0 auto;height:14px;border-radius:14px 14px 0 0;background:#0002}.bag small{opacity:.85}.bag h2{font:700 34px/1.05 "Playfair Display","EB Garamond",Georgia,serif;margin:26px 0 8px}.bag p{margin:0;flex:1}.bag b{font-size:22px}form{display:flex;gap:10px;margin:26px 0 60px;background:#fff;border-radius:12px;padding:16px;align-items:end;flex-wrap:wrap}label{display:grid;gap:4px;font-size:14px;font-weight:700;flex:1}select,input,button{font:inherit;padding:11px 12px;border:1px solid #bda98c;border-radius:8px;background:#fff;color:inherit;width:100%}button{background:#2a1a0a;color:#fff;border:0;font-weight:700;width:auto;padding:12px 24px;cursor:pointer}.said{background:#dcebd9;border-radius:10px;padding:12px 16px;margin:0 0 20px}@media(max-width:800px){.shelf{grid-template-columns:1fr 1fr}h1{font-size:46px}}</style>
<header><span>Fernweh Coffee</span><span><?= $sold ?> bags sent so far</span></header><main><h1>Roasted on Tuesday. At your door by Friday.</h1><p class="lead">Four coffees, no subscription, no app. Pick a bag and we write you when it leaves.</p>
<?php if ($said): ?><p class="said" role="status"><?= $e($said) ?></p><?php endif ?>
<div class="shelf"><?php foreach ($coffees as $c): ?><article class="bag" style="background:<?= $e($c['tone']) ?>;color:<?= $e($c['ink']) ?>"><small><?= $e($c['origin']) ?></small><h2><?= $e($c['name']) ?></h2><p><?= $e($c['taste']) ?></p><b><?= $money((int) $c['cents']) ?></b><small>250 g</small></article><?php endforeach ?></div>
<form method="post"><label>Coffee<select name="coffee"><?php foreach ($coffees as $c): ?><option value="<?= (int) $c['id'] ?>"><?= $e($c['name']) ?></option><?php endforeach ?></select></label><label>Bags<input type="number" name="bags" value="2" min="1" max="20"></label><label>Your email<input type="email" name="email" placeholder="you@example.com" required></label><button>Order</button></form></main></html>
