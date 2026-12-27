<?php /** @var array $cases @var bool $showSection */ ?>
<div class="rows">
<?php foreach ($cases as $c): ?>
  <a class="row <?= $c['tone'] === 'off' ? 'off' : '' ?>" href="<?= url('z/' . $c['id']) ?>">
    <span class="num"><?= e($c['number']) ?></span>
    <span class="who"><strong><?= e($c['customer']) ?></strong><small><?= e($c['address'] ?: $c['phone']) ?></small></span>
    <span class="what"><span><?= icon($c['category']) ?><?= e(category_label($c)) ?></span><small><?= e($c['item_names'] ? implode(', ', $c['item_names']) : mb_strimwidth(str_replace("\n", ' ', $c['description']), 0, 90, '…')) ?></small></span>
    <span class="sup"><?= e(implode(', ', $c['suppliers'])) ?></span>
    <span class="ppl"><?php foreach ($c['people'] as $u) echo badge($u) ?></span>
    <span class="when"><?php if ($c['planned_on']): ?><?= d($c['planned_on']) ?><?php if ($c['planned_time']): ?> <small><?= e($c['planned_time']) ?></small><?php endif ?><?php endif ?></span>
    <span class="state <?= $c['tone'] ?>"><?= slats($c) ?><span><?= e(($showSection ?? false) && $c['section'] !== 'zakazka' && $c['section'] !== 'horrman' ? SECTIONS[$c['section']]['one'] . ': ' . mb_strtolower($c['status']) : $c['status']) ?></span></span>
  </a>
<?php endforeach ?>
</div>
