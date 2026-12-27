<?php
$id = $c['id'];
$steps = steps_of($c['section']);
$isJob = $c['section'] !== 'poptavka';
$paid = array_sum(array_column($payments, 'amount'));
$left = $c['price'] !== null ? $c['price'] - $paid : null;
$noInvoice = count(array_filter($purchases, fn($p) => $p['invoice_no'] === ''));
$today = date('Y-m-d');
$close = '<button type="button" class="btn" data-close>Zavřít</button>';
$methods = function (string $sel = 'hotove') {
    $h = '<label class="f"><span>Jak</span><select name="method">';
    foreach (METHODS as $k => $l) $h .= "<option value=\"$k\"" . ($k === $sel ? ' selected' : '') . '>' . e($l) . '</option>';
    return $h . '</select></label>';
};
?>
<div class="head case">
  <div>
    <p class="crumb"><a href="<?= url(SECTIONS[$c['section']]['path']) ?>"><?= e(SECTIONS[$c['section']]['one']) ?></a> <b><?= e($c['number']) ?></b><?php if ($isJob && $c['inq_seq']): ?> <span>z poptávky <?= e(format_number('poptavka', (int) $c['inq_year'], (int) $c['inq_seq'])) ?></span><?php endif ?></p>
    <h1><?= e($c['customer']) ?></h1>
    <p class="meta"><?= icon($c['category']) ?><?= e(category_label($c)) ?> <span class="state <?= $c['tone'] ?>"><span><?= e($c['status']) ?></span></span></p>
  </div>
  <div class="actions">
    <?php if (!$isJob && !$c['cancelled']): ?><button class="btn primary" data-open="prevest"><?= icon('sipka') ?>Převést na zakázku</button><?php endif ?>
    <a class="btn" href="<?= url("z/$id/upravit") ?>">Upravit</a>
    <button class="btn" data-open="dalsi">Další</button>
  </div>
</div>

<?php if ($c['phone'] || $c['address'] || $c['email']): ?>
<div class="quick">
  <?php if ($c['phone']): ?><a class="btn" href="tel:<?= e(preg_replace('/[^\d+]/', '', preg_split('~[,;/]~', $c['phone'])[0])) ?>"><?= icon('telefon') ?><?= e($c['phone']) ?></a><?php endif ?>
  <?php if ($c['address']): ?><a class="btn" target="_blank" rel="noopener" href="https://mapy.cz/zakladni?q=<?= rawurlencode($c['address']) ?>"><?= icon('mapa') ?><?= e($c['address']) ?></a><?php endif ?>
  <?php if ($c['email']): ?><a class="btn" href="mailto:<?= e($c['email']) ?>"><?= icon('mail') ?><?= e($c['email']) ?></a><?php endif ?>
</div>
<?php endif ?>

<ol class="steps">
  <?php foreach ($steps as $k => $label): $on = $c['steps'][$k] ?? null; ?>
    <li class="<?= $on ? 'on' : '' ?>"><button data-open="krok-<?= $k ?>" <?= $c['cancelled'] ? 'disabled' : '' ?>><span class="tick"><?= $on ? icon('check') : '' ?></span><span><?= e($label) ?></span><small><?= $on ? d($on) : 'Označit' ?></small></button></li>
  <?php endforeach ?>
</ol>
<?php foreach ($steps as $k => $label): $on = $c['steps'][$k] ?? null; ?>
<dialog id="krok-<?= $k ?>">
  <?= form("z/$id/krok") ?>
    <input type="hidden" name="step" value="<?= $k ?>">
    <h2><?= e($label) ?></h2>
    <label class="f"><span>Datum</span><input type="date" name="on_date" value="<?= $on ?: $today ?>" required></label>
    <?php if ($k === 'fav'): ?><label class="f"><span>Číslo vydané faktury (FAV)</span><input name="invoice_no" maxlength="60" value="<?= e($c['invoice_no']) ?>"></label><?php endif ?>
    <?php if ($k === 'fap' && $noInvoice): ?><label class="f"><span>Číslo faktury dodavatele (FAP)</span><input name="invoice_no" maxlength="60"></label><?php endif ?>
    <?php if ($k === 'zaplaceno' && !$on && ($left === null || $left > 0)): ?><div class="grid2"><label class="f"><span>Přijatá částka (Kč, nepovinné)</span><input name="amount" inputmode="numeric" value="<?= $left ?? '' ?>"></label><?= $methods() ?></div><?php endif ?>
    <div class="actions"><button class="btn primary"><?= $on ? 'Uložit' : 'Označit jako hotové' ?></button><?php if ($on): ?><button class="btn danger" name="undo" value="1">Zrušit krok</button><?php endif ?><?= $close ?></div>
  </form>
</dialog>
<?php endforeach ?>

<div class="cols">
<div>
  <?php if ($c['description'] !== ''): ?><section class="card"><h2><?= $c['section'] === 'servis' ? 'Závada nebo požadavek' : 'Požadavek' ?></h2><p class="text"><?= e($c['description']) ?></p></section><?php endif ?>

  <section class="card" id="produkty">
    <div class="cardhead"><h2>Produkty</h2><button class="btn" data-open="produkt-novy"><?= icon('plus') ?>Přidat produkt</button></div>
    <?php if (!$items): ?><p class="empty">Přidejte výrobek s rozměry, poznámkou a fotkou.</p><?php endif ?>
    <?php foreach ($items as $n => $it): ?>
      <article class="item" id="p<?= $it['id'] ?>">
        <span class="pos"><?= $n + 1 ?></span>
        <div>
          <h3><?= e($it['name'] ?: CATEGORIES[$it['category']]) ?><?php if ($it['place'] !== ''): ?> <span><?= e($it['place']) ?></span><?php endif ?></h3>
          <p class="meta"><?= icon($it['category']) ?><?= e(category_label($it)) ?></p>
          <dl class="dims">
            <div><dt>Šířka</dt><dd><?= $it['width'] ? number_format($it['width'], 0, '', ' ') . ' mm' : '–' ?></dd></div>
            <div><dt>Výška</dt><dd><?= $it['height'] ? number_format($it['height'], 0, '', ' ') . ' mm' : '–' ?></dd></div>
            <div><dt>Kusů</dt><dd><?= $it['qty'] ?></dd></div>
          </dl>
          <?php if ($it['note'] !== ''): ?><p class="text"><?= e($it['note']) ?></p><?php endif ?>
          <?php $list = $photos[$it['id']] ?? []; $item = (int) $it['id']; require __DIR__ . '/_photos.php' ?>
          <div class="mini"><button class="link" data-open="produkt-<?= $it['id'] ?>">Upravit</button>
            <?= form("z/$id/produktpryc", 'data-confirm="Smazat produkt i s jeho fotkami?"') ?><input type="hidden" name="id" value="<?= $it['id'] ?>"><button class="link danger">Smazat</button></form></div>
        </div>
      </article>
      <dialog id="produkt-<?= $it['id'] ?>" class="wide"><?php require __DIR__ . '/_item_form.php' ?></dialog>
    <?php endforeach ?>
    <dialog id="produkt-novy" class="wide"><?php $it = null; require __DIR__ . '/_item_form.php' ?></dialog>
  </section>

  <section class="card" id="fotky"><h2>Ostatní fotky</h2>
    <?php $list = $casePhotos; $item = 0; require __DIR__ . '/_photos.php' ?>
  </section>

  <section class="card" id="historie"><h2>Poznámky a historie</h2>
    <?= form("z/$id/poznamka", 'class="notebox"') ?><textarea name="text" rows="2" required aria-label="Nová poznámka" placeholder="Napište poznámku pro ostatní"></textarea><button class="btn">Přidat</button></form>
    <ul class="events">
      <?php foreach ($events as $ev): ?><li class="<?= $ev['kind'] ?>"><p class="text"><?= e($ev['text']) ?></p><small><?= e($ev['name'] ?? '') ?>, <?= d($ev['at']) ?> <?= substr($ev['at'], 11, 5) ?></small></li><?php endforeach ?>
    </ul>
  </section>
</div>

<div>
  <section class="card" id="termin"><h2>Termín a montéři</h2>
    <p class="term"><?= $c['planned_on'] ? '<b>' . e(day_name($c['planned_on'])) . '</b>' . ($c['planned_time'] ? ' v ' . e($c['planned_time']) : '') : 'Termín zatím není' ?></p>
    <?php if ($c['people']): ?><ul class="crew"><?php foreach ($c['people'] as $u): ?><li><?= badge($u) ?><?= e($u['name']) ?></li><?php endforeach ?></ul><?php else: ?><p class="empty">Nikdo není přiřazený.</p><?php endif ?>
    <?php if ($c['contact']): ?><p><small>Kontaktní osoba</small><br><?= e($c['contact']) ?></p><?php endif ?>
    <p><small>Přijato <?= d($c['received_on']) ?></small></p>
  </section>

  <section class="card" id="nakup">
    <div class="cardhead"><h2>Dodavatelé</h2><button class="btn" data-open="nakup-novy"><?= icon('plus') ?>Přidat</button></div>
    <?php if (!$purchases): ?><p class="empty">Zatím bez dodavatele.</p><?php endif ?>
    <?php foreach ([...$purchases, null] as $p): ?>
      <?php if ($p): ?>
      <div class="line">
        <div><b><?= e($p['supplier']) ?></b>
          <small><?= $p['ordered_on'] ? 'Objednáno ' . d($p['ordered_on']) : 'Neobjednáno' ?></small>
          <small><?= $p['invoice_no'] !== '' ? 'FAP ' . e($p['invoice_no']) . ' z ' . d($p['invoice_on']) : 'Faktura zatím nepřišla' ?></small>
          <?php if ($p['note'] !== ''): ?><small><?= e($p['note']) ?></small><?php endif ?></div>
        <button class="link" data-open="nakup-<?= $p['id'] ?>">Upravit</button>
      </div>
      <?php endif ?>
      <dialog id="nakup-<?= $p['id'] ?? 'novy' ?>">
        <?= form("z/$id/nakup", 'id="fn' . ($p['id'] ?? '') . '"') ?>
          <input type="hidden" name="id" value="<?= $p['id'] ?? '' ?>">
          <h2><?= $p ? 'Objednávka u dodavatele' : 'Přidat dodavatele' ?></h2>
          <?= supplier_field((int) ($p['supplier_id'] ?? 0), true) ?>
          <label class="f"><span>Objednáno dne</span><input type="date" name="ordered_on" value="<?= e($p['ordered_on'] ?? '') ?>"></label>
          <div class="grid2">
            <label class="f"><span>Číslo faktury (FAP)</span><input name="invoice_no" maxlength="60" value="<?= e($p['invoice_no'] ?? '') ?>"></label>
            <label class="f"><span>Datum faktury</span><input type="date" name="invoice_on" value="<?= e($p['invoice_on'] ?? '') ?>"></label>
          </div>
          <label class="f"><span>Poznámka</span><input name="note" maxlength="500" value="<?= e($p['note'] ?? '') ?>"></label>
        </form>
        <div class="actions"><button class="btn primary" form="fn<?= $p['id'] ?? '' ?>">Uložit</button>
          <?php if ($p): ?><?= form("z/$id/nakuppryc", 'data-confirm="Smazat tuto objednávku?"') ?><input type="hidden" name="id" value="<?= $p['id'] ?>"><button class="btn danger">Smazat</button></form><?php endif ?>
          <?= $close ?></div>
      </dialog>
    <?php endforeach ?>
  </section>

  <section class="card" id="platby">
    <div class="cardhead"><h2>Platby zákazníka</h2><button class="btn" data-open="platba"><?= icon('plus') ?>Přidat</button></div>
    <dl class="money">
      <div><dt>Cena</dt><dd><?= $c['price'] !== null ? kc((int) $c['price']) : 'neuvedena' ?></dd></div>
      <div><dt>Přijato</dt><dd><?= kc($paid) ?></dd></div>
      <?php if ($left !== null): ?><div class="<?= $left > 0 ? 'due' : '' ?>"><dt><?= $left < 0 ? 'Přeplatek' : 'Zbývá' ?></dt><dd><?= kc((int) abs($left)) ?></dd></div><?php endif ?>
      <?php if ($c['invoice_no'] !== ''): ?><div><dt>Vydaná faktura</dt><dd><?= e($c['invoice_no']) ?></dd></div><?php endif ?>
    </dl>
    <?php foreach ($payments as $p): ?>
      <div class="line"><div><b><?= kc((int) $p['amount']) ?></b><small><?= e(METHODS[$p['method']]) ?> <?= d($p['paid_on']) ?><?= $p['note'] !== '' ? ', ' . e($p['note']) : '' ?></small></div>
        <?= form("z/$id/platbapryc", 'data-confirm="Smazat tuto platbu?"') ?><input type="hidden" name="id" value="<?= $p['id'] ?>"><button class="link danger">Smazat</button></form></div>
    <?php endforeach ?>
    <dialog id="platba"><?= form("z/$id/platba") ?><h2>Přidat platbu</h2>
      <div class="grid2"><label class="f"><span>Částka (Kč)</span><input name="amount" inputmode="numeric" required></label><?= $methods() ?></div>
      <label class="f"><span>Datum</span><input type="date" name="paid_on" value="<?= $today ?>" required></label>
      <label class="f"><span>Poznámka</span><input name="note" maxlength="300" placeholder="např. záloha"></label>
      <div class="actions"><button class="btn primary">Přidat</button><?= $close ?></div></form></dialog>
  </section>

  <?php if ($related): ?><section class="card"><h2>Další záznamy zákazníka</h2>
    <?php foreach ($related as $r): ?><a class="line" href="<?= url('z/' . $r['id']) ?>"><div><b><?= e($r['number']) ?></b><small><?= e(category_label($r)) ?>, <?= d($r['received_on']) ?></small></div><small><?= e($r['status']) ?></small></a><?php endforeach ?>
  </section><?php endif ?>
</div>
</div>

<dialog id="prevest"><h2><?= $isJob ? 'Přesunout do jiné sekce' : 'Kam poptávku převést?' ?></h2>
  <p><?= $isJob ? 'Záznam dostane nové číslo. Všechny údaje zůstanou.' : 'Všechny údaje, produkty i fotky se přenesou a přidělí se číslo.' ?></p>
  <?= form("z/$id/prevest", 'class="choices"') ?>
    <?php foreach (array_diff_key(SECTIONS, ['poptavka' => 1, $c['section'] => 1]) as $k => $s): ?><button name="target" value="<?= $k ?>"><?= icon($k) ?><?= e($s['one']) ?></button><?php endforeach ?>
  </form><?= $close ?></dialog>

<dialog id="dalsi"><h2>Další možnosti</h2>
  <div class="stack">
    <?php if ($isJob): ?><button class="btn" data-open="prevest">Přesunout do jiné sekce</button><?php endif ?>
    <?= form("z/$id/zrusit", 'class="stack"') ?>
      <?php if (!$c['cancelled']): ?><label class="f"><span>Důvod zrušení (nepovinné)</span><input name="reason" maxlength="500"></label><?php endif ?>
      <button class="btn"><?= $c['cancelled'] ? 'Obnovit' : ($isJob ? 'Zrušit zakázku' : 'Zrušit poptávku') ?></button></form>
    <?php if (current_user()['is_admin']): ?><?= form("z/$id/smazat", 'data-confirm="Přesunout záznam do koše?"') ?><button class="btn danger">Smazat záznam</button></form><?php endif ?>
    <?= $close ?>
  </div></dialog>
