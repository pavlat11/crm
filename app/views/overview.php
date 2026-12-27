<div class="head">
  <h1>Přehled</h1>
  <div class="seg">
    <a href="<?= url('', ['kdo' => 'ja']) ?>" <?= $mine ? 'aria-current="true"' : '' ?>>Moje</a>
    <a href="<?= url('', ['kdo' => 'vsichni']) ?>" <?= $mine ? '' : 'aria-current="true"' ?>>Celá firma</a>
  </div>
</div>
<ul class="queue">
  <?php foreach ($tiles as $t): ?>
    <li><a href="<?= e($t['url']) ?>" class="<?= $t['n'] ? '' : 'zero' ?>"><b><?= $t['n'] ?></b><span><?= e($t['label']) ?></span></a></li>
  <?php endforeach ?>
</ul>
<?php if ($late): ?>
  <h2>Po termínu</h2>
  <?php $cases = $late; $showSection = true; require __DIR__ . '/_rows.php' ?>
<?php endif ?>
<?php
$byDay = [];
foreach ($next as $c) $byDay[$c['planned_on']][] = $c;
?>
<?php foreach ($byDay as $day => $cases): ?>
  <h2><?= e(day_name($day)) ?></h2>
  <?php $showSection = true; require __DIR__ . '/_rows.php' ?>
<?php endforeach ?>
<?php if (!$byDay): ?>
  <h2>Nejbližší termíny</h2>
  <p class="empty">Nic není naplánováno. Termín zaměření nebo montáže zadáte u poptávky či zakázky a objeví se tady.</p>
<?php endif ?>
