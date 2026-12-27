<?php
/** @var string $title @var string $nav @var string $content */
$me = current_user();
$flash = $me ? take_flash() : '';
$short = ['poptavka' => 'Poptávky', 'zakazka' => 'Zakázky', 'horrman' => 'Hörmann', 'servis' => 'Servis'];
?>
<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#16353b">
<title><?= e($title) ?> · Janajanu CRM</title>
<link rel="stylesheet" href="<?= asset('app.css') ?>">
<link rel="manifest" href="<?= asset('manifest.json') ?>">
<link rel="icon" href="<?= asset('icon-192.png') ?>">
<link rel="apple-touch-icon" href="<?= asset('icon-192.png') ?>">
<script src="<?= asset('app.js') ?>" defer></script>
</head>
<body data-base="<?= e(base()) ?>" class="<?= $me ? '' : 'out' ?>">
<?php if ($me): ?>
<header class="side">
  <a class="brand" href="<?= url() ?>"><span class="slats" aria-hidden="true"><i class="on"></i><i class="on"></i><i class="on"></i></span>Janajanu</a>
  <nav>
    <a href="<?= url() ?>" <?= $nav === 'prehled' ? 'aria-current="page"' : '' ?>><?= icon('prehled') ?>Přehled</a>
    <?php foreach (SECTIONS as $k => $s): ?>
      <a href="<?= url($s['path']) ?>" <?= $nav === $k ? 'aria-current="page"' : '' ?>><?= icon($k) ?><span class="long"><?= e($s['label']) ?></span><span class="short"><?= e($short[$k]) ?></span></a>
    <?php endforeach ?>
  </nav>
  <a class="gear" href="<?= url('nastaveni') ?>" <?= $nav === 'nastaveni' ? 'aria-current="page"' : '' ?>><?= icon('vic') ?><span>Nastavení</span></a>
</header>
<div class="top">
  <form class="search" action="<?= url('vse') ?>" role="search">
    <?= icon('hledat') ?><input type="search" name="q" placeholder="Jméno, telefon, číslo zakázky, faktura…" aria-label="Hledat ve všem" value="<?= $nav === '' && is_string($_GET['q'] ?? null) ? e($_GET['q']) : '' ?>">
  </form>
  <button class="btn primary" data-open="novy"><?= icon('plus') ?><span>Nový záznam</span></button>
</div>
<dialog id="novy">
  <h2>Co chcete založit?</h2>
  <div class="choices">
    <?php foreach (SECTIONS as $k => $s): ?>
      <a href="<?= url("nova/$k") ?>"><?= icon($k) ?><?= e($s['one']) ?></a>
    <?php endforeach ?>
  </div>
  <button class="btn" data-close>Zavřít</button>
</dialog>
<?php endif ?>
<main>
<?php if ($flash !== ''): ?><p class="flash" role="status"><?= icon('check') ?><?= e($flash) ?></p><?php endif ?>
<?= $content ?>
</main>
</body>
</html>
