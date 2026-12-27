<?php /** @var array $c @var array $list @var int $item */ ?>
<div class="photos">
  <?php foreach ($list as $p): ?>
    <figure><a href="<?= url("foto/{$p['id']}") ?>" data-photo><img src="<?= url("foto/{$p['id']}/nahled") ?>" alt="Fotka ze dne <?= d($p['created_at']) ?>" loading="lazy"></a>
      <?= form("z/{$c['id']}/fotkapryc", 'data-confirm="Smazat tuto fotku?"') ?><input type="hidden" name="id" value="<?= $p['id'] ?>"><button aria-label="Smazat fotku">×</button></form></figure>
  <?php endforeach ?>
  <?= form("z/{$c['id']}/fotky", 'enctype="multipart/form-data" class="addphoto" data-autosubmit') ?>
    <input type="hidden" name="id" value="<?= $item ?: '' ?>">
    <label><?= icon('foto') ?><span>Přidat foto</span><input type="file" name="photos[]" accept="image/*" multiple data-photos></label>
  </form>
</div>
