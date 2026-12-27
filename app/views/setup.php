<form method="post" class="gate">
  <p class="brand"><span class="slats" aria-hidden="true"><i class="on"></i><i class="on"></i><i class="on"></i></span>Janajanu</p>
  <h1>První spuštění</h1>
  <p>Založte si účet správce. Ostatní lidi přidáte hned potom.</p>
  <?php if ($error): ?><p class="error" role="alert"><?= e($error) ?></p><?php endif ?>
  <label class="f"><span>Vaše jméno</span><input name="name" required value="<?= e(in('name')) ?>"></label>
  <label class="f"><span>Přihlašovací jméno</span><input name="login" autocomplete="username" autocapitalize="none" required value="<?= e(in('login')) ?>"></label>
  <label class="f"><span>Heslo (aspoň 8 znaků)</span><input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
  <h2>Navázat na papírovou evidenci</h2>
  <p>Zadejte poslední použitá čísla. Systém bude pokračovat dalším.</p>
  <div class="grid3">
    <label class="f"><span>Zakázky</span><input name="last_zakazka" inputmode="numeric" placeholder="např. 508" value="<?= e(in('last_zakazka')) ?>"></label>
    <label class="f"><span>Hörmann (H<?= date('y') ?>-)</span><input name="last_horrman" inputmode="numeric" placeholder="např. 130" value="<?= e(in('last_horrman')) ?>"></label>
    <label class="f"><span>Servis (S<?= date('y') ?>-)</span><input name="last_servis" inputmode="numeric" placeholder="0" value="<?= e(in('last_servis')) ?>"></label>
  </div>
  <button class="btn primary">Začít</button>
</form>
