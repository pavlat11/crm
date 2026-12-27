<div class="notice">
  <h1><?= e($heading) ?></h1>
  <p><?= e($text) ?></p>
  <?php if (!empty($back)): ?><button class="btn primary" data-back>Zpět</button><?php else: ?><a class="btn primary" href="<?= url() ?>">Na přehled</a><?php endif ?>
</div>
