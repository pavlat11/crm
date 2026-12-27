# Janajanu CRM

Evidence poptávek, zakázek, zakázek Hörmann a servisu. Funguje v prohlížeči na počítači i v mobilu.

## Co je potřeba

PHP 8.1 nebo novější s rozšířeními `pdo_sqlite`, `gd`, `mbstring` a `zip`. Žádná další databáze ani instalace balíčků.

## Spuštění na vlastním počítači

```
php -d upload_max_filesize=20M -d post_max_size=64M -S localhost:8080 -t public public/index.php
```

Otevřete http://localhost:8080 a založte účet správce.

## Nasazení na webhosting (Apache)

1. Nahrajte celý repozitář. Pokud to hosting umí, nastavte kořen webu na složku `public/`. Jinak se o přesměrování postará soubor `.htaccess`.
2. Zapněte HTTPS.
3. Data se ukládají do složky `data/`, do které musí mít PHP právo zápisu. Bezpečnější je dát je úplně mimo web: vytvořte `config.php` s obsahem `<?php return ['data_dir' => '/cesta/mimo/web'];`
4. **Hned po nahrání** web otevřete a založte účet správce. Stránka prvního spuštění je do té doby přístupná každému.
5. Ověřte, že adresa `/data/crm.sqlite` nevrací soubor.

Na serveru s nginx musí kořen webu mířit na `public/`, soubory `.htaccess` tam neplatí.

## Nasazení v Dockeru

```
docker build -t crm .
docker run -d -p 8080:80 -v crm-data:/data crm
```

Složka `/data` musí být na trvalém disku, jinak se data při restartu ztratí. Před kontejner patří HTTPS proxy, která nastavuje hlavičku `X-Forwarded-Proto`.

## Zálohy

Správce stáhne databázi i fotky v Nastavení. Obnova: rozbalte zálohu do složky s daty.

## Vývoj

- `app/model.php` pravidla: číslování, stavy, převod poptávky, vyhledávání
- `app/actions.php` stránky a formuláře
- `app/views/` šablony
- `tests/run.php` testy, spouští se `php tests/run.php`

Repozitář nesmí obsahovat skutečné údaje zákazníků. Složka `data/` je proto v `.gitignore`.
