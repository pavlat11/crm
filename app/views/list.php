<?php
$defs = filters($section);
$state = isset($defs[$f['stav']]) ? $f['stav'] : ($f['q'] === '' ? 'aktivni' : '');
$link = fn(array $change) => url($path, array_filter($change + $f, fn($v) => $v !== ''));
$pages = (int) ceil($total / 50);
?>
<div class="head">
  <h1><?= e($section ? SECTIONS[$section]['label'] : ($f['q'] !== '' ? 'Hledání' : ($defs[$state][0] ?? 'Všechny záznamy'))) ?> <small><?= $total ?></small></h1>
  <?php if ($section): ?><a class="btn" href="<?= url("nova/$section") ?>"><?= icon('plus') ?><?= e(SECTIONS[$section]['new']) ?></a><?php endif ?>
</div>
<nav class="tabs" aria-label="Kategorie">
  <a href="<?= e($link(['kat' => '', 'typ' => ''])) ?>" <?= $f['kat'] === '' ? 'aria-current="true"' : '' ?>>Vše</a>
  <?php foreach (CATEGORIES as $k => $label): ?>
    <a href="<?= e($link(['kat' => $k, 'typ' => ''])) ?>" <?= $f['kat'] === $k ? 'aria-current="true"' : '' ?>><?= icon($k) ?><?= e($label) ?></a>
  <?php endforeach ?>
</nav>
<form class="filters" action="<?= url($path) ?>" data-autosubmit>
  <?php if ($f['kat'] !== ''): ?><input type="hidden" name="kat" value="<?= e($f['kat']) ?>"><?php endif ?>
  <?php if ($f['kat'] === 'vrata'): ?>
    <select name="typ" aria-label="Montáž nebo servis"><option value="">Montáž i servis</option>
      <?php foreach (SUBTYPES as $k => $l): ?><option value="<?= $k ?>" <?= $f['typ'] === $k ? 'selected' : '' ?>><?= e($l) ?></option><?php endforeach ?></select>
  <?php endif ?>
  <select name="stav" aria-label="Stav">
    <?php if ($state === ''): ?><option value="">Jakýkoli stav</option><?php endif ?>
    <?php foreach ($defs as $k => [$l]): ?><option value="<?= $k ?>" <?= $state === $k ? 'selected' : '' ?>><?= e($l) ?></option><?php endforeach ?></select>
  <?php if ($people): ?><select name="kdo" aria-label="Montér"><option value="">Všichni montéři</option>
    <?php foreach ($people as $u): ?><option value="<?= $u['id'] ?>" <?= $f['kdo'] === (string) $u['id'] ? 'selected' : '' ?>><?= e($u['name']) ?></option><?php endforeach ?></select><?php endif ?>
  <select name="dod" aria-label="Dodavatel"><option value="">Všichni dodavatelé</option>
    <?php foreach ($suppliers as $s): ?><option value="<?= $s['id'] ?>" <?= $f['dod'] === (string) $s['id'] ? 'selected' : '' ?>><?= e($s['name']) ?></option><?php endforeach ?></select>
  <input type="search" name="q" value="<?= e($f['q']) ?>" placeholder="Hledat v seznamu" aria-label="Hledat v seznamu">
  <noscript><button class="btn">Filtrovat</button></noscript>
</form>
<?php if ($cases): ?>
  <?php $showSection = $section === ''; require __DIR__ . '/_rows.php' ?>
  <?php if ($pages > 1): ?>
    <p class="pager">
      <?php if ($page > 1): ?><a class="btn" href="<?= e($link(['strana' => $page - 1])) ?>">Předchozí</a><?php endif ?>
      Strana <?= $page ?> z <?= $pages ?>
      <?php if ($page < $pages): ?><a class="btn" href="<?= e($link(['strana' => $page + 1])) ?>">Další</a><?php endif ?>
    </p>
  <?php endif ?>
<?php else: ?>
  <p class="empty"><?= implode('', array_diff_key($f, ['stav' => 1])) === '' ? 'Zatím tu nic není.' : 'Tomuto výběru nic neodpovídá.' ?>
    <?php if (implode('', $f) !== ''): ?><a href="<?= url($path) ?>">Zrušit filtry</a><?php endif ?></p>
<?php endif ?>
