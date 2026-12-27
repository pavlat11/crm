<?php $admin = (bool) $me['is_admin']; $close = '<button type="button" class="btn" data-close>Zavřít</button>'; ?>
<div class="head"><h1>Nastavení</h1><?= form('odhlasit') ?><button class="btn">Odhlásit <?= e($me['name']) ?></button></form></div>
<div class="cols even">
<div>
  <section class="card" id="lide">
    <div class="cardhead"><h2>Lidé a montéři</h2><?php if ($admin): ?><button class="btn" data-open="clovek-novy"><?= icon('plus') ?>Přidat</button><?php endif ?></div>
    <p>Montér bez přihlášení jde k zakázkám přiřadit, jen se do systému nedostane.</p>
    <?php foreach ([...$users, null] as $u): ?>
      <?php if ($u): ?>
      <div class="line <?= $u['active'] ? '' : 'off' ?>"><?= badge($u) ?><div><b><?= e($u['name']) ?></b><small><?= e(implode(', ', array_filter([$u['is_installer'] ? 'montér' : '', $u['is_admin'] ? 'správce' : '', $u['login'] ? 'přihlášení: ' . $u['login'] : 'bez přihlášení', $u['active'] ? '' : 'neaktivní']))) ?></small></div>
        <?php if ($admin): ?><button class="link" data-open="clovek-<?= $u['id'] ?>">Upravit</button><?php endif ?></div>
      <?php endif ?>
      <?php if ($admin): ?>
      <dialog id="clovek-<?= $u['id'] ?? 'novy' ?>"><?= form('nastaveni/clovek') ?>
        <input type="hidden" name="id" value="<?= $u['id'] ?? '' ?>"><h2><?= $u ? e($u['name']) : 'Přidat člověka' ?></h2>
        <label class="f"><span>Jméno</span><input name="name" required maxlength="80" value="<?= e($u['name'] ?? '') ?>"></label>
        <div class="grid2"><label class="f"><span>Písmeno</span><input name="mark" maxlength="2" value="<?= e($u['mark'] ?? '') ?>" placeholder="např. B"></label>
          <label class="f"><span>Barva</span><input type="color" name="color" value="<?= e($u['color'] ?? '#3d5a80') ?>"></label></div>
        <label class="tickbox"><input type="checkbox" name="is_installer" <?= $u['is_installer'] ?? 1 ? 'checked' : '' ?>> Montér, jde přiřadit k zakázce</label>
        <label class="tickbox"><input type="checkbox" name="is_admin" <?= $u['is_admin'] ?? 0 ? 'checked' : '' ?>> Správce, může mazat a měnit nastavení</label>
        <?php if ($u): ?><label class="tickbox"><input type="checkbox" name="active" <?= $u['active'] ? 'checked' : '' ?>> Aktivní</label><?php endif ?>
        <div class="grid2"><label class="f"><span>Přihlašovací jméno</span><input name="login" maxlength="80" autocapitalize="none" autocomplete="off" value="<?= e($u['login'] ?? '') ?>"></label>
          <label class="f"><span><?= ($u['login'] ?? '') ? 'Nové heslo' : 'Heslo' ?></span><input name="password" type="password" minlength="8" autocomplete="new-password" placeholder="<?= ($u['login'] ?? '') ? 'beze změny' : 'aspoň 8 znaků' ?>"></label></div>
        <div class="actions"><button class="btn primary">Uložit</button><?= $close ?></div></form></dialog>
      <?php endif ?>
    <?php endforeach ?>
  </section>
  <section class="card" id="heslo"><h2>Moje heslo</h2>
    <?= form('nastaveni/heslo') ?><div class="grid2">
      <label class="f"><span>Současné heslo</span><input name="old" type="password" required autocomplete="current-password"></label>
      <label class="f"><span>Nové heslo</span><input name="password" type="password" minlength="8" required autocomplete="new-password"></label></div>
      <button class="btn">Změnit heslo</button></form></section>
</div>
<div>
  <section class="card" id="dodavatele">
    <div class="cardhead"><h2>Dodavatelé</h2><button class="btn" data-open="dodavatel-novy"><?= icon('plus') ?>Přidat</button></div>
    <?php foreach ([...$suppliers, null] as $s): ?>
      <?php if ($s): ?><div class="line <?= $s['active'] ? '' : 'off' ?>"><div><b><?= e($s['name']) ?></b><small><?= e(implode(', ', array_filter([$s['phone'], $s['email'], $s['note'], $s['active'] ? '' : 'skrytý']))) ?></small></div><button class="link" data-open="dodavatel-<?= $s['id'] ?>">Upravit</button></div><?php endif ?>
      <dialog id="dodavatel-<?= $s['id'] ?? 'novy' ?>"><?= form('nastaveni/dodavatel') ?>
        <input type="hidden" name="id" value="<?= $s['id'] ?? '' ?>"><h2><?= $s ? e($s['name']) : 'Přidat dodavatele' ?></h2>
        <label class="f"><span>Název</span><input name="name" required maxlength="80" value="<?= e($s['name'] ?? '') ?>"></label>
        <div class="grid2"><label class="f"><span>Telefon</span><input name="phone" type="tel" value="<?= e($s['phone'] ?? '') ?>"></label><label class="f"><span>E-mail</span><input name="email" type="email" value="<?= e($s['email'] ?? '') ?>"></label></div>
        <label class="f"><span>Poznámka</span><input name="note" value="<?= e($s['note'] ?? '') ?>"></label>
        <?php if ($s): ?><label class="tickbox"><input type="checkbox" name="active" <?= $s['active'] ? 'checked' : '' ?>> Nabízet při výběru</label><?php endif ?>
        <div class="actions"><button class="btn primary">Uložit</button><?= $close ?></div></form></dialog>
    <?php endforeach ?>
  </section>
  <?php if ($admin): ?>
  <section class="card" id="cisla"><h2>Číslování</h2><p>Poslední čísla použitá na papíře v roce <?= e(setting('last_year', date('Y'))) ?>. Nové záznamy pokračují dalším volným číslem.</p>
    <?= form('nastaveni/cisla') ?><div class="grid3">
      <?php foreach (['zakazka' => 'Zakázky', 'horrman' => 'Hörmann', 'servis' => 'Servis'] as $k => $l): ?><label class="f"><span><?= $l ?></span><input name="last_<?= $k ?>" inputmode="numeric" value="<?= e(setting("last_$k", '0')) ?>"></label><?php endforeach ?></div>
      <label class="tickbox"><input type="checkbox" name="yearly_zakazka" <?= setting('yearly_zakazka', '1') === '1' ? 'checked' : '' ?>> Zakázky číslovat každý rok znovu od 1</label>
      <button class="btn">Uložit</button></form></section>
  <section class="card"><h2>Záloha</h2><p>Stáhne celou databázi i fotky. Uložte si ji občas mimo server.</p><a class="btn" href="<?= url('nastaveni/zaloha') ?>">Stáhnout zálohu</a></section>
  <section class="card" id="kos"><h2>Koš</h2><?php if (!$trash): ?><p class="empty">Koš je prázdný.</p><?php endif ?>
    <?php foreach ($trash as $c): ?><div class="line"><div><b><?= e($c['number']) ?> <?= e($c['customer']) ?></b></div><?= form('nastaveni/obnovit') ?><input type="hidden" name="id" value="<?= $c['id'] ?>"><button class="link">Obnovit</button></form></div><?php endforeach ?></section>
  <?php endif ?>
</div>
</div>
