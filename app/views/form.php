<?php $g = fn(string $k) => is_scalar($v[$k] ?? null) ? e($v[$k]) : ''; ?>
<div class="head"><h1><?= $case ? 'Upravit ' . e(case_number($case)) : e(SECTIONS[$section]['new']) ?></h1></div>
<?php if ($error): ?><p class="error" role="alert"><?= e($error) ?></p><?php endif ?>
<?= form($case ? "z/{$case['id']}/upravit" : "nova/$section", 'class="card big"') ?>
  <?php if ($case): ?><input type="hidden" name="rev" value="<?= $g('rev') ?>"><?php endif ?>
  <?= category_fields((string) ($v['category'] ?? ''), (string) ($v['subtype'] ?? '')) ?>
  <div class="grid2">
    <label class="f suggest"><span>Zákazník</span><input name="customer" required maxlength="300" autocomplete="off" data-customer value="<?= $g('customer') ?>" placeholder="Jméno nebo firma" <?= $case ? '' : 'autofocus' ?>></label>
    <label class="f"><span>Telefon</span><input name="phone" type="tel" maxlength="60" autocomplete="off" value="<?= $g('phone') ?>"></label>
    <label class="f"><span>Adresa</span><input name="address" maxlength="300" autocomplete="off" value="<?= $g('address') ?>" placeholder="Ulice, město, PSČ"></label>
    <label class="f"><span>E-mail</span><input name="email" type="email" maxlength="200" autocomplete="off" value="<?= $g('email') ?>"></label>
  </div>
  <label class="f"><span><?= $section === 'servis' ? 'Závada nebo požadavek' : 'Co zákazník chce' ?></span><textarea name="description" rows="4"><?= $g('description') ?></textarea></label>
  <div class="grid2">
    <?php if (!$case) echo supplier_field((int) ($v['supplier'] ?? 0)) ?>
    <div class="grid2 tight">
      <label class="f"><span>Termín zaměření / montáže</span><input name="planned_on" type="date" value="<?= $g('planned_on') ?>"></label>
      <label class="f"><span>Čas</span><input name="planned_time" type="time" value="<?= $g('planned_time') ?>"></label>
    </div>
  </div>
  <?php if ($people): ?>
  <fieldset class="pick"><legend>Montéři</legend><div class="people">
    <?php foreach ($people as $u): ?>
      <label><input type="checkbox" name="users[]" value="<?= $u['id'] ?>" <?= in_array((int) $u['id'], array_map('intval', $chosen), true) ? 'checked' : '' ?>><span><?= badge($u) ?><?= e($u['name']) ?></span></label>
    <?php endforeach ?>
  </div></fieldset>
  <?php endif ?>
  <details <?= $error || ($case && ($case['contact'] || $case['price'])) ? 'open' : '' ?>>
    <summary>Další údaje</summary>
    <div class="grid2">
      <label class="f"><span>Kontaktní osoba</span><input name="contact" maxlength="300" value="<?= $g('contact') ?>"></label>
      <label class="f"><span>Cena pro zákazníka (Kč)</span><input name="price" inputmode="numeric" value="<?= $g('price') ?>"></label>
      <label class="f"><span>Datum přijetí</span><input name="received_on" type="date" value="<?= $g('received_on') ?>"></label>
      <label class="f"><span>Číslo</span><input name="number" maxlength="20" value="<?= e($number) ?>" placeholder="přidělí se samo"></label>
    </div>
  </details>
  <div class="actions"><button class="btn primary"><?= $case ? 'Uložit' : 'Založit' ?></button><a class="btn" href="<?= $case ? url("z/{$case['id']}") : url(SECTIONS[$section]['path']) ?>">Zrušit</a></div>
</form>
