<?php /** @var array $c @var array|null $it */ $it ??= null; ?>
<?= form("z/{$c['id']}/produkt", 'enctype="multipart/form-data"') ?>
  <input type="hidden" name="id" value="<?= $it['id'] ?? '' ?>">
  <h2><?= $it ? 'Upravit produkt' : 'Přidat produkt' ?></h2>
  <?= category_fields($it['category'] ?? $c['category'], $it['subtype'] ?? $c['subtype']) ?>
  <div class="grid2">
    <label class="f"><span>Produkt</span><input name="name" maxlength="300" value="<?= e($it['name'] ?? '') ?>" placeholder="např. horizontální žaluzie"></label>
    <label class="f"><span>Pozice</span><input name="place" maxlength="300" value="<?= e($it['place'] ?? '') ?>" placeholder="např. kuchyň, levé okno"></label>
  </div>
  <div class="grid3">
    <label class="f"><span>Šířka (mm)</span><input name="width" inputmode="numeric" value="<?= e($it['width'] ?? '') ?>"></label>
    <label class="f"><span>Výška (mm)</span><input name="height" inputmode="numeric" value="<?= e($it['height'] ?? '') ?>"></label>
    <label class="f"><span>Kusů</span><input name="qty" inputmode="numeric" value="<?= e($it['qty'] ?? 1) ?>"></label>
  </div>
  <label class="f"><span>Poznámka</span><textarea name="note" rows="2"><?= e($it['note'] ?? '') ?></textarea></label>
  <label class="f"><span>Fotky</span><input type="file" name="photos[]" accept="image/*" multiple data-photos></label>
  <div class="actions"><button class="btn primary"><?= $it ? 'Uložit' : 'Přidat' ?></button><button type="button" class="btn" data-close>Zavřít</button></div>
</form>
