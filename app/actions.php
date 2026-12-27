<?php
declare(strict_types=1);

function dispatch(string $method, string $path): void
{
    $post = $method === 'POST';
    if (!val('SELECT 1 FROM users WHERE is_admin = 1')) {
        $path === 'start' ? page_setup($post) : redirect('start');
    }
    if ($path === 'prihlaseni') {
        page_login($post);
    }
    $me = current_user();
    if (!$me) {
        redirect('prihlaseni');
    }
    if ($post) {
        if (!$_POST && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
            throw new UserError('Nahrávané fotky jsou dohromady příliš velké. Zkuste jich poslat méně najednou.');
        }
        if (!hash_equals(csrf(), in('csrf'))) {
            throw new UserError('Stránka byla otevřená příliš dlouho. Vraťte se, obnovte ji a zkuste to znovu.');
        }
    }

    if ($path === '') {
        page_overview($me);
    }
    if ($path === 'vse') {
        page_list('');
    }
    foreach (SECTIONS as $key => $s) {
        if ($path === $s['path']) {
            page_list($key);
        }
        if ($path === "nova/$key") {
            page_form($key, null, $post);
        }
    }
    if (preg_match('~^z/(\d{1,9})(?:/([a-z]+))?$~', $path, $m)) {
        $case = get_case((int) $m[1]) ?? not_found();
        $action = $m[2] ?? '';
        if ($action === '' && !$post) {
            page_detail($case);
        }
        if ($action === 'upravit') {
            page_form($case['section'], $case, $post);
        }
        if ($post && isset(CASE_ACTIONS[$action])) {
            $id = (int) $case['id'];
            $anchor = (CASE_ACTIONS[$action])($id, $case);
            redirect("z/$id" . (is_string($anchor) ? "#$anchor" : ''));
        }
    }
    if (preg_match('~^foto/(\d{1,9})(/nahled)?$~', $path, $m)) {
        send_photo((int) $m[1], isset($m[2]));
    }
    if ($path === 'zakaznici.json') {
        send_customers();
    }
    if ($path === 'nastaveni') {
        page_settings($me);
    }
    if ($post && preg_match('~^nastaveni/([a-z]+)$~', $path, $m) && isset(SETTINGS_ACTIONS[$m[1]])) {
        $anchor = (SETTINGS_ACTIONS[$m[1]])($me);
        redirect('nastaveni' . (is_string($anchor) ? "#$anchor" : ''));
    }
    if ($path === 'nastaveni/zaloha') {
        send_backup();
    }
    if ($post && $path === 'odhlasit') {
        q('DELETE FROM sessions WHERE token = ?', [session_row()['token']]);
        redirect('prihlaseni');
    }
    not_found();
}

/* ---------- First start and signing in ---------- */

function page_setup(bool $post): never
{
    $error = '';
    if ($post) {
        try {
            $id = tx(function () {
                if (val('SELECT 1 FROM users WHERE is_admin = 1')) {
                    throw new UserError('Systém už je nastavený.');
                }
                $name = in('name', 80);
                $login = in('login', 80);
                if ($name === '' || $login === '') {
                    throw new UserError('Vyplňte jméno i přihlašovací jméno.');
                }
                $id = insert('users', ['name' => $name, 'login' => $login, 'password' => check_password_rules(in('password')),
                    'mark' => mb_strtoupper(mb_substr($name, 0, 1)), 'is_admin' => 1]);
                save_last_numbers();
                return $id;
            });
            sign_in($id);
            redirect('nastaveni#lide');
        } catch (UserError $e) {
            $error = $e->getMessage();
        }
    }
    view('setup', ['error' => $error], 'První spuštění');
}

function save_last_numbers(): void
{
    foreach (['zakazka' => 'Poslední číslo zakázky', 'horrman' => 'Poslední číslo Hörmann', 'servis' => 'Poslední číslo servisu'] as $k => $label) {
        set_setting("last_$k", (string) (in_int("last_$k", $label) ?? 0));
    }
    set_setting('last_year', date('Y'));
}

function page_login(bool $post): never
{
    if (current_user()) {
        redirect('');
    }
    $error = '';
    if ($post) {
        $login = in('login', 80);
        $keys = ['ip:' . ($_SERVER['REMOTE_ADDR'] ?? ''), 'login:' . fold($login)];
        $since = time() - 900;
        q('DELETE FROM login_failures WHERE at < ?', [$since]);
        $tries = (int) val('SELECT count(*) FROM login_failures WHERE who = ?', [$keys[1]]);
        // Behind a proxy everybody shares one address, hence the higher limit.
        $from = (int) val('SELECT count(*) FROM login_failures WHERE who = ?', [$keys[0]]);
        if ($tries >= 10 || $from >= 60) {
            $error = 'Příliš mnoho pokusů. Zkuste to znovu za 15 minut.';
        } else {
            $u = row('SELECT * FROM users WHERE login = ? AND active = 1 AND password IS NOT NULL', [$login]);
            // Verify against a dummy hash too, so timing doesn't reveal which logins exist.
            $hash = $u['password'] ?? '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG';
            if (password_verify(in('password'), $hash) && $u) {
                q('DELETE FROM login_failures WHERE who = ?', [$keys[1]]);
                sign_in((int) $u['id']);
                redirect('');
            }
            foreach ($keys as $k) {
                insert('login_failures', ['who' => $k, 'at' => time()]);
            }
            $error = 'Jméno nebo heslo nesouhlasí.';
        }
    }
    view('login', ['error' => $error], 'Přihlášení');
}

/* ---------- Overview and lists ---------- */

function page_overview(array $me): never
{
    $mine = ($_GET['kdo'] ?? ($me['is_installer'] ? 'ja' : '')) === 'ja';
    $who = $mine ? (string) $me['id'] : '';
    $tiles = [];
    foreach ([['poptavka', 'aktivni', 'Otevřené poptávky', 'poptavky'], ['', 'objednat', 'Čeká na objednání', 'vse'], ['', 'fap', 'Čeká na fakturu dodavatele', 'vse'],
              ['', 'fakturovat', 'K fakturaci', 'vse'], ['', 'nezaplaceno', 'Nezaplaceno zákazníkem', 'vse']] as [$section, $state, $label, $path]) {
        $tiles[] = ['label' => $label, 'n' => find_cases($section, ['stav' => $state, 'kdo' => $who], 1, 1)[1],
            'url' => url($path, ['stav' => $state, 'kdo' => $who])];
    }
    $sql = "FROM cases c WHERE c.deleted = 0 AND c.cancelled = 0 AND c.planned_on IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM case_steps s WHERE s.case_id = c.id AND s.step IN ('dokonceno', 'montaz'))"
        . ($mine ? ' AND EXISTS (SELECT 1 FROM case_users cu WHERE cu.case_id = c.id AND cu.user_id = ' . (int) $me['id'] . ')' : '');
    $today = date('Y-m-d');
    $late = enrich(rows("SELECT c.* $sql AND c.planned_on < ? ORDER BY c.planned_on DESC LIMIT 30", [$today]));
    $next = enrich(rows("SELECT c.* $sql AND c.planned_on >= ? ORDER BY c.planned_on, coalesce(c.planned_time, '99') LIMIT 60", [$today]));
    view('overview', compact('mine', 'tiles', 'late', 'next'), 'Přehled', 'prehled');
}

function page_list(string $section): never
{
    $f = [];
    foreach (['q', 'stav', 'kat', 'typ', 'kdo', 'dod'] as $k) {
        $f[$k] = is_string($_GET[$k] ?? null) ? trim($_GET[$k]) : '';
    }
    $page = max(1, (int) ($_GET['strana'] ?? 1));
    [$cases, $total] = find_cases($section, $f, $page);
    $path = $section ? SECTIONS[$section]['path'] : 'vse';
    $people = rows('SELECT id, name FROM users WHERE is_installer = 1 AND active = 1 ORDER BY name');
    $suppliers = rows('SELECT id, name FROM suppliers WHERE active = 1 ORDER BY fold(name)');
    view('list', compact('section', 'f', 'page', 'cases', 'total', 'path', 'people', 'suppliers'),
        $section ? SECTIONS[$section]['label'] : 'Všechny záznamy', $section);
}

/* ---------- Case: form and detail ---------- */

function page_form(string $section, ?array $case, bool $post): never
{
    $error = '';
    $v = $case ?? ['received_on' => date('Y-m-d')];
    $chosen = $case ? array_column(rows('SELECT user_id FROM case_users WHERE case_id = ?', [$case['id']]), 'user_id') : [];
    $number = $case ? case_number($case) : '';
    if ($post) {
        $chosen = array_map('intval', (array) ($_POST['users'] ?? []));
        $number = in('number', 20);
        $v = $_POST + $v;
        try {
            $data = in_category() + [
                'customer' => in('customer'), 'contact' => in('contact'), 'phone' => in('phone', 60), 'email' => in('email', 200),
                'address' => in('address'), 'description' => in('description', 5000),
                'received_on' => in_date('received_on') ?? date('Y-m-d'), 'planned_on' => in_date('planned_on'),
                'planned_time' => preg_match('/^\d\d:\d\d$/', in('planned_time')) ? in('planned_time') : null,
                'price' => in_int('price', 'Cena'),
            ];
            if ($data['customer'] === '') {
                throw new UserError('Vyplňte jméno zákazníka nebo firmy.');
            }
            $id = tx(function () use ($case, $section, $data, $chosen, $number) {
                $old = $case ? ['rev' => (int) in('rev')] + $case : null;
                $id = save_case($old, $section, $data, $chosen, $number);
                if (!$case && ($supplier = supplier_from_form($_POST))) {
                    insert('purchases', ['case_id' => $id, 'supplier_id' => $supplier]);
                }
                return $id;
            });
            flash($case ? 'Uloženo.' : SECTIONS[$section]['one'] . ' ' . case_number(get_case($id)) . ' je založená.');
            redirect("z/$id");
        } catch (UserError $e) {
            http_response_code(422);
            $error = $e->getMessage();
        }
    }
    $people = rows('SELECT * FROM users WHERE is_installer = 1 AND (active = 1 OR id IN (SELECT user_id FROM case_users WHERE case_id = ?)) ORDER BY name', [$case['id'] ?? 0]);
    view('form', compact('section', 'case', 'v', 'chosen', 'number', 'error', 'people'),
        $case ? 'Upravit ' . case_number($case) : SECTIONS[$section]['new'], $section);
}

function page_detail(array $case): never
{
    $id = (int) $case['id'];
    $c = enrich([$case])[0];
    $photos = $casePhotos = [];
    foreach (rows('SELECT * FROM photos WHERE case_id = ? ORDER BY id', [$id]) as $p) {
        $p['item_id'] ? $photos[$p['item_id']][] = $p : $casePhotos[] = $p;
    }
    $items = rows('SELECT * FROM items WHERE case_id = ? ORDER BY id', [$id]);
    $purchases = rows('SELECT p.*, s.name supplier FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE case_id = ? ORDER BY p.id', [$id]);
    $payments = rows('SELECT * FROM payments WHERE case_id = ? ORDER BY paid_on, id', [$id]);
    $events = rows('SELECT e.*, u.name FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE case_id = ? ORDER BY e.id DESC', [$id]);
    $phone = preg_replace('/\D/', '', $c['phone']);
    $related = strlen($phone) >= 9 ? enrich(rows(
        "SELECT * FROM cases WHERE deleted = 0 AND id <> ? AND replace(replace(phone, ' ', ''), '+', '') LIKE ? ORDER BY received_on DESC LIMIT 10",
        [$id, '%' . substr($phone, -9) . '%']
    )) : [];
    view('detail', compact('c', 'items', 'photos', 'casePhotos', 'purchases', 'payments', 'events', 'related'),
        $c['number'] . ' ' . $c['customer'], $c['section']);
}

/** POST /z/{id}/{action}. A returned string is the anchor to scroll to. */
const CASE_ACTIONS = [
    'krok' => 'do_step', 'prevest' => 'do_convert', 'zrusit' => 'do_cancel', 'smazat' => 'do_delete', 'poznamka' => 'do_note',
    'produkt' => 'do_item', 'produktpryc' => 'do_item_delete', 'fotky' => 'do_photos', 'fotkapryc' => 'do_photo_delete',
    'nakup' => 'do_purchase', 'nakuppryc' => 'do_purchase_delete', 'platba' => 'do_payment', 'platbapryc' => 'do_payment_delete',
];

function do_step(int $id, array $case): void
{
    $step = in('step');
    if (isset($_POST['undo'])) {
        set_step($id, $step, null);
        return;
    }
    $date = in_date('on_date') ?? date('Y-m-d');
    tx(function () use ($id, $step, $date) {
        set_step($id, $step, $date);
        if ($step === 'fav') {
            update('cases', $id, ['invoice_no' => in('invoice_no', 60)]);
        }
        if ($step === 'fap' && in('invoice_no', 60) !== '') {
            q("UPDATE purchases SET invoice_no = ?, invoice_on = ? WHERE case_id = ? AND invoice_no = ''", [in('invoice_no', 60), $date, $id]);
        }
        $amount = $step === 'zaplaceno' ? in_int('amount', 'Částka') : null;
        if ($amount) {
            add_payment($id, $date, $amount, in('method'), '');
        }
    });
}

function do_convert(int $id): void
{
    convert_case($id, in('target'));
    $c = get_case($id);
    sync_purchase_steps($id);
    flash('Převedeno. Nové číslo je ' . case_number($c) . '.');
}

function do_cancel(int $id, array $case): void
{
    $off = $case['cancelled'] ? 0 : 1;
    update('cases', $id, ['cancelled' => $off]);
    $why = in('reason', 500);
    log_event($id, $off ? 'Zrušeno' . ($why !== '' ? ": $why" : '') : 'Obnoveno');
}

function do_delete(int $id, array $case): never
{
    need_admin();
    update('cases', $id, ['deleted' => 1]);
    log_event($id, 'Přesunuto do koše');
    flash('Záznam je v koši. Obnovit ho můžete v Nastavení.');
    redirect(SECTIONS[$case['section']]['path']);
}

function do_note(int $id): string
{
    if (in('text', 3000) !== '') {
        log_event($id, in('text', 3000), 'poznamka');
    }
    return 'historie';
}

/** Id from the form, checked to belong to this case; 0 for a new row. */
function own_id(string $table, int $case): int
{
    $id = (int) in('id');
    if ($id && !val("SELECT 1 FROM $table WHERE id = ? AND case_id = ?", [$id, $case])) {
        throw new UserError('Položka už neexistuje.');
    }
    return $id;
}

function do_item(int $case): string
{
    $id = own_id('items', $case);
    $data = in_category() + [
        'name' => in('name'), 'place' => in('place'), 'width' => in_int('width', 'Šířka'), 'height' => in_int('height', 'Výška'),
        'qty' => max(1, in_int('qty', 'Počet kusů') ?? 1), 'note' => in('note', 2000),
    ];
    $isNew = !$id;
    tx(function () use (&$id, $case, $data, $isNew) {
        if ($isNew) {
            $id = insert('items', $data + ['case_id' => $case]);
        } else {
            update('items', $id, $data);
        }
        store_photos($case, $id, $_FILES['photos'] ?? []);
        log_event($case, ($isNew ? 'Přidán produkt: ' : 'Upraven produkt: ') . ($data['name'] ?: CATEGORIES[$data['category']]));
    });
    return "p$id";
}

function do_item_delete(int $case): string
{
    $id = own_id('items', $case);
    tx(function () use ($id, $case) {
        $item = row('SELECT * FROM items WHERE id = ?', [$id]);
        if ($item) {
            delete_photos('item_id = ?', [$id]);
            q('DELETE FROM items WHERE id = ?', [$id]);
            log_event($case, 'Smazán produkt: ' . ($item['name'] ?: CATEGORIES[$item['category']])
                . ($item['width'] || $item['height'] ? " ({$item['width']} × {$item['height']} mm)" : ''));
        }
    });
    return 'produkty';
}

function do_photos(int $case): string
{
    $item = own_id('items', $case);
    $n = tx(fn() => store_photos($case, $item ?: null, $_FILES['photos'] ?? []));
    if ($n) {
        log_event($case, 'Přidáno: ' . plural($n, 'fotka', 'fotky', 'fotek'));
    }
    return $item ? "p$item" : 'fotky';
}

function do_photo_delete(int $case): string
{
    $id = own_id('photos', $case);
    $item = val('SELECT item_id FROM photos WHERE id = ?', [$id]);
    delete_photos('id = ?', [$id]);
    log_event($case, 'Smazána fotka');
    return $item ? "p$item" : 'fotky';
}

function do_purchase(int $case): string
{
    $id = own_id('purchases', $case);
    tx(function () use ($id, $case) {
        $supplier = supplier_from_form($_POST) ?? throw new UserError('Vyberte dodavatele.');
        $data = ['supplier_id' => $supplier, 'ordered_on' => in_date('ordered_on'), 'invoice_no' => in('invoice_no', 60),
            'invoice_on' => in_date('invoice_on'), 'note' => in('note', 500)];
        if ($data['invoice_no'] !== '' && !$data['invoice_on']) {
            $data['invoice_on'] = date('Y-m-d');
        }
        $id ? update('purchases', $id, $data) : insert('purchases', $data + ['case_id' => $case]);
        log_event($case, ($id ? 'Upravena objednávka: ' : 'Přidána objednávka: ') . val('SELECT name FROM suppliers WHERE id = ?', [$supplier])
            . ($data['invoice_no'] !== '' ? ', FAP ' . $data['invoice_no'] : ''));
        sync_purchase_steps($case);
    });
    return 'nakup';
}

function do_purchase_delete(int $case): string
{
    $id = own_id('purchases', $case);
    $name = val('SELECT s.name FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?', [$id]);
    q('DELETE FROM purchases WHERE id = ?', [$id]);
    log_event($case, "Smazána objednávka: $name");
    return 'nakup';
}

function add_payment(int $case, string $date, int $amount, string $method, string $note): void
{
    $method = isset(METHODS[$method]) ? $method : 'hotove';
    insert('payments', ['case_id' => $case, 'paid_on' => $date, 'amount' => $amount, 'method' => $method, 'note' => $note]);
    log_event($case, 'Platba ' . kc($amount) . ', ' . mb_strtolower(METHODS[$method]) . ($note !== '' ? ", $note" : ''));
}

function do_payment(int $case, array $c): string
{
    $amount = in_int('amount', 'Částka');
    if (!$amount) {
        throw new UserError('Vyplňte částku.');
    }
    tx(function () use ($case, $c, $amount) {
        $date = in_date('paid_on') ?? date('Y-m-d');
        add_payment($case, $date, $amount, in('method'), in('note', 300));
        $sum = (int) val('SELECT sum(amount) FROM payments WHERE case_id = ?', [$case]);
        $done = val("SELECT 1 FROM case_steps WHERE case_id = ? AND step = 'zaplaceno'", [$case]);
        if ($c['price'] && $sum >= $c['price'] && !$done && $c['section'] !== 'poptavka') {
            set_step($case, 'zaplaceno', $date);
        }
    });
    return 'platby';
}

function do_payment_delete(int $case): string
{
    $id = own_id('payments', $case);
    $p = row('SELECT * FROM payments WHERE id = ?', [$id]);
    if ($p) {
        q('DELETE FROM payments WHERE id = ?', [$id]);
        log_event($case, 'Smazána platba ' . kc((int) $p['amount']) . ' z ' . d($p['paid_on']));
    }
    return 'platby';
}

/* ---------- Files and data for scripts ---------- */

function send_photo(int $id, bool $thumb): never
{
    $file = val('SELECT p.file FROM photos p JOIN cases c ON c.id = p.case_id WHERE p.id = ? AND c.deleted = 0', [$id]) ?? not_found();
    $path = data_dir() . '/photos/' . ($thumb ? 't_' : '') . $file;
    if (!is_file($path)) {
        not_found();
    }
    header('Content-Type: image/jpeg');
    header('Cache-Control: private, max-age=31536000, immutable');
    header('Content-Length: ' . filesize($path));
    readfile($path);
    exit;
}

/** Known customers for the form, the latest details of each. */
function send_customers(): never
{
    $q = fold(is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '');
    $list = mb_strlen($q) < 2 ? [] : rows(
        "SELECT customer, contact, phone, email, address, max(id) FROM cases WHERE deleted = 0
         AND (instr(fold(customer), ?) > 0 OR instr(replace(phone, ' ', ''), ?) > 0)
         GROUP BY fold(customer), replace(phone, ' ', '') ORDER BY max(id) DESC LIMIT 6",
        [$q, str_replace(' ', '', $q)]
    );
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($list, JSON_UNESCAPED_UNICODE);
    exit;
}

function send_backup(): never
{
    need_admin();
    set_time_limit(300);
    $tmp = tempnam(sys_get_temp_dir(), 'crm');
    unlink($tmp);
    db()->exec('VACUUM INTO ' . db()->quote("$tmp.sqlite"));
    $zip = new ZipArchive();
    $zip->open("$tmp.zip", ZipArchive::CREATE);
    $zip->addFile("$tmp.sqlite", 'crm.sqlite');
    foreach (rows('SELECT file FROM photos') as $p) {
        foreach (['', 't_'] as $prefix) {
            $file = data_dir() . "/photos/$prefix{$p['file']}";
            if (is_file($file)) {
                $zip->addFile($file, "photos/$prefix{$p['file']}");
                $zip->setCompressionName("photos/$prefix{$p['file']}", ZipArchive::CM_STORE);
            }
        }
    }
    $zip->close();
    header('Content-Type: application/zip');
    header('Content-Disposition: attachment; filename="crm-zaloha-' . date('Y-m-d') . '.zip"');
    header('Content-Length: ' . filesize("$tmp.zip"));
    readfile("$tmp.zip");
    unlink("$tmp.zip");
    unlink("$tmp.sqlite");
    exit;
}

/* ---------- Settings ---------- */

const SETTINGS_ACTIONS = ['clovek' => 'do_user', 'dodavatel' => 'do_supplier', 'cisla' => 'do_numbers', 'heslo' => 'do_password', 'obnovit' => 'do_restore'];

function page_settings(array $me): never
{
    $users = rows('SELECT * FROM users ORDER BY active DESC, name');
    $suppliers = rows('SELECT * FROM suppliers ORDER BY active DESC, fold(name)');
    $trash = $me['is_admin'] ? enrich(rows('SELECT * FROM cases WHERE deleted = 1 ORDER BY id DESC LIMIT 100')) : [];
    view('settings', compact('me', 'users', 'suppliers', 'trash'), 'Nastavení', 'nastaveni');
}

function do_user(array $me): string
{
    need_admin();
    $id = (int) in('id');
    $login = in('login', 80);
    $password = in('password');
    $data = [
        'name' => in('name', 80), 'mark' => mb_strtoupper(in('mark', 2)), 'login' => $login !== '' ? $login : null,
        'color' => preg_match('/^#[0-9a-f]{6}$/i', in('color')) ? in('color') : '#3d5a80',
        'is_admin' => (int) isset($_POST['is_admin']), 'is_installer' => (int) isset($_POST['is_installer']), 'active' => $id ? (int) isset($_POST['active']) : 1,
    ];
    if ($data['name'] === '') {
        throw new UserError('Vyplňte jméno.');
    }
    if ($id === (int) $me['id'] && (!$data['is_admin'] || !$data['active'] || !$data['login'])) {
        throw new UserError('Sám sobě správcovství ani přihlášení vzít nemůžete. Musí to udělat jiný správce.');
    }
    if ($login !== '' && val('SELECT 1 FROM users WHERE login = ? AND id <> ?', [$login, $id])) {
        throw new UserError("Přihlašovací jméno „{$login}“ už někdo má.");
    }
    if ($password !== '') {
        $data['password'] = check_password_rules($password);
    } elseif ($login !== '' && !val('SELECT password FROM users WHERE id = ?', [$id])) {
        throw new UserError('K přihlašovacímu jménu nastavte i heslo.');
    }
    if ($id) {
        update('users', $id, $data);
        if ($id !== (int) $me['id'] && ($password !== '' || !$data['active'] || !$data['login'])) {
            q('DELETE FROM sessions WHERE user_id = ?', [$id]);
        }
    } else {
        insert('users', $data);
    }
    flash('Uloženo.');
    return 'lide';
}

function do_supplier(): string
{
    $id = (int) in('id');
    $data = ['name' => in('name', 80), 'phone' => in('phone', 60), 'email' => in('email', 200), 'note' => in('note', 1000), 'active' => $id ? (int) isset($_POST['active']) : 1];
    if ($data['name'] === '') {
        throw new UserError('Vyplňte název dodavatele.');
    }
    foreach (rows('SELECT name FROM suppliers WHERE id <> ?', [$id]) as $s) {
        if (fold($s['name']) === fold($data['name'])) {
            throw new UserError("Dodavatel „{$s['name']}“ už v seznamu je.");
        }
    }
    $id ? update('suppliers', $id, $data) : insert('suppliers', $data);
    flash('Uloženo.');
    return 'dodavatele';
}

function do_numbers(): string
{
    need_admin();
    save_last_numbers();
    set_setting('yearly_zakazka', isset($_POST['yearly_zakazka']) ? '1' : '0');
    flash('Uloženo.');
    return 'cisla';
}

function do_password(array $me): string
{
    if (!password_verify(in('old'), (string) val('SELECT password FROM users WHERE id = ?', [$me['id']]))) {
        throw new UserError('Současné heslo nesouhlasí.');
    }
    update('users', (int) $me['id'], ['password' => check_password_rules(in('password'))]);
    q('DELETE FROM sessions WHERE user_id = ? AND token <> ?', [$me['id'], session_row()['token']]);
    flash('Heslo je změněné.');
    return 'heslo';
}

function do_restore(): string
{
    need_admin();
    $id = (int) in('id');
    if (val('SELECT 1 FROM cases WHERE id = ? AND deleted = 1', [$id])) {
        update('cases', $id, ['deleted' => 0]);
        log_event($id, 'Obnoveno z koše');
        flash('Záznam je obnovený.');
    }
    return 'kos';
}
