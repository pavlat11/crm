<form method="post" class="gate">
  <p class="brand"><span class="slats" aria-hidden="true"><i class="on"></i><i class="on"></i><i class="on"></i></span>Janajanu</p>
  <h1>Přihlášení</h1>
  <?php if ($error): ?><p class="error" role="alert"><?= e($error) ?></p><?php endif ?>
  <label class="f"><span>Přihlašovací jméno</span><input name="login" autocomplete="username" autocapitalize="none" required autofocus value="<?= e(in('login')) ?>"></label>
  <label class="f"><span>Heslo</span><input name="password" type="password" autocomplete="current-password" required></label>
  <button class="btn primary">Přihlásit se</button>
</form>
