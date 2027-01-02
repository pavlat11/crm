# Firma Janů CRM

Evidence poptávek, servisu, objednávek a objednávek Hörmann. Funguje v prohlížeči na počítači i v mobilu.

## Zkušební verze v HTML

Složka `docs/` je celé CRM jen v HTML a JavaScriptu, bez serveru a databáze. Běží na GitHub Pages: v repozitáři **Settings → Pages**, Source **Deploy from a branch**, složka **/docs** nebo **/ (root)**, funguje obojí.

Data i fotky zůstávají v prohlížeči, kde byly zadané. Nesdílejí se mezi lidmi ani zařízeními. V Nastavení se dají uložit do souboru a načíst jinde.

Objednávka vzniká vždy z poptávky. Čísla přijatých a vydaných faktur se píší přímo do seznamu: po přijaté faktuře ji montéři uvidí v Montáži, vydanou se uzavře.

Data ze starší verze se při prvním otevření sama převedou a jejich původní podobu nabídne ke stažení Nastavení.

Zbytek návodu popisuje serverovou verzi v PHP se společnou databází. Ta zůstala u původních, podrobnějších pravidel.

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
- `docs/model.js` a `docs/app.js` pravidla a stránky HTML verze, testy `node --test`

Repozitář nesmí obsahovat skutečné údaje zákazníků. Složka `data/` je proto v `.gitignore`.
