<?php
declare(strict_types=1);

/** An error whose message is meant for the person using the app. */
class UserError extends RuntimeException {}

const SECTIONS = [
    'poptavka' => ['label' => 'Poptávky', 'one' => 'Poptávka', 'new' => 'Nová poptávka', 'path' => 'poptavky'],
    'zakazka'  => ['label' => 'Zakázky', 'one' => 'Zakázka', 'new' => 'Nová zakázka', 'path' => 'zakazky'],
    'horrman'  => ['label' => 'Zakázky Hörmann', 'one' => 'Zakázka Hörmann', 'new' => 'Nová zakázka Hörmann', 'path' => 'hormann'],
    'servis'   => ['label' => 'Servis', 'one' => 'Servis', 'new' => 'Nový servis', 'path' => 'servis'],
];

const CATEGORIES = [
    'vnitrni' => 'Vnitřní stínění',
    'venkovni' => 'Venkovní stínění',
    'vrata' => 'Vrata',
    'ostatni' => 'Ostatní',
];

const SUBTYPES = ['montaz' => 'Montáž', 'servis' => 'Servis'];

const METHODS = ['hotove' => 'Hotově', 'prevod' => 'Převodem', 'karta' => 'Kartou'];

/** Steps of each section in their usual order. Any of them can be skipped. */
const STEPS = [
    'poptavka' => [
        'kontakt' => 'Zákazník kontaktován',
        'zamereno' => 'Zaměřeno',
        'nabidka' => 'Nabídka odeslána',
    ],
    'zakazka' => [
        'zamereno' => 'Zaměřeno',
        'objednano' => 'Objednáno',
        'fap' => 'Faktura od dodavatele',
        'montaz' => 'Namontováno',
        'fav' => 'Faktura vystavena',
        'zaplaceno' => 'Zaplaceno od zákazníka',
        'dokonceno' => 'Dokončeno',
    ],
    'servis' => [
        'zamereno' => 'Zaměřeno',
        'objednano' => 'Objednáno',
        'fap' => 'Faktura od dodavatele',
        'fav' => 'Faktura vystavena',
        'zaplaceno' => 'Zaplaceno od zákazníka',
        'dokonceno' => 'Hotovo',
    ],
];

function steps_of(string $section): array
{
    return STEPS[$section] ?? STEPS['zakazka'];
}

/** List filters: label and SQL condition over cases c. */
function filters(string $section): array
{
    $has = fn(string $s) => "EXISTS (SELECT 1 FROM case_steps s WHERE s.case_id = c.id AND s.step = '$s')";
    $open = "c.cancelled = 0 AND NOT {$has('dokonceno')}";
    if ($section === 'poptavka') {
        return [
            'aktivni' => ['Otevřené', "c.section = 'poptavka' AND c.cancelled = 0"],
            'zamerit' => ['K zaměření', "c.section = 'poptavka' AND c.cancelled = 0 AND NOT {$has('zamereno')}"],
            'nabidka' => ['Čeká na nabídku', "c.section = 'poptavka' AND c.cancelled = 0 AND {$has('zamereno')} AND NOT {$has('nabidka')}"],
            'prevedene' => ['Převedené na zakázku', "c.section <> 'poptavka' AND c.inq_seq IS NOT NULL"],
            'zrusene' => ['Zrušené', "c.section = 'poptavka' AND c.cancelled = 1"],
        ];
    }
    $job = "c.section <> 'poptavka'";
    return [
        'aktivni' => ['Rozpracované', $section === '' ? $open : "$job AND $open"],
        'objednat' => ['Čeká na objednání', "$job AND $open AND NOT {$has('objednano')}"],
        'fap' => ['Čeká na fakturu dodavatele', "$job AND $open AND {$has('objednano')} AND NOT {$has('fap')}"],
        'fakturovat' => ['K fakturaci', "$job AND c.cancelled = 0 AND ({$has('montaz')} OR {$has('dokonceno')}) AND NOT {$has('fav')} AND NOT {$has('zaplaceno')}"],
        'nezaplaceno' => ['Nezaplaceno', "$job AND c.cancelled = 0 AND ({$has('fav')} OR {$has('montaz')} OR {$has('dokonceno')}) AND NOT {$has('zaplaceno')}"],
        'hotove' => ['Dokončené', "$job AND c.cancelled = 0 AND {$has('dokonceno')}"],
        'zrusene' => ['Zrušené', ($section === '' ? '' : "$job AND ") . 'c.cancelled = 1'],
        'vse' => ['Vše', $section === '' ? '1' : $job],
    ];
}

function setting(string $key, string $default = ''): string
{
    return (string) (val('SELECT value FROM settings WHERE key = ?', [$key]) ?? $default);
}

function set_setting(string $key, string $value): void
{
    q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [$key, $value]);
}

/* ---------- Numbers ---------- */

function format_number(string $section, int $year, int $seq): string
{
    $yy = sprintf('%02d', $year % 100);
    return match ($section) {
        'poptavka' => sprintf('P%s-%03d', $yy, $seq),
        'horrman' => sprintf('H%s-%03d', $yy, $seq),
        'servis' => sprintf('S%s-%03d', $yy, $seq),
        // Plain running number as in the paper book; the year is added only when it isn't the current one.
        default => $year === (int) date('Y') ? (string) $seq : "$seq/$yy",
    };
}

function case_number(array $c): string
{
    return $c['section'] === 'poptavka'
        ? format_number('poptavka', (int) $c['inq_year'], (int) $c['inq_seq'])
        : format_number($c['section'], (int) $c['seq_year'], (int) $c['seq']);
}

/** Call inside tx(). */
function next_seq(string $section, int $year): int
{
    if ($section === 'poptavka') {
        return 1 + (int) val('SELECT max(inq_seq) FROM cases WHERE inq_year = ?', [$year]);
    }
    $yearly = $section !== 'zakazka' || setting('yearly_zakazka', '1') === '1';
    $max = $yearly
        ? val('SELECT max(seq) FROM cases WHERE section = ? AND seq_year = ?', [$section, $year])
        : val('SELECT max(seq) FROM cases WHERE section = ?', [$section]);
    // Last number used on paper, for the year in which it was entered.
    $last = !$yearly || (int) setting('last_year') === $year ? (int) setting("last_$section", '0') : 0;
    return max((int) $max, $last) + 1;
}

/** Reads a number typed by hand: "508", "508/26" or "H26-130". Returns [year, seq]. */
function parse_number(string $section, string $text, int $year): array
{
    $text = strtoupper(str_replace(' ', '', $text));
    if ($section === 'zakazka' && preg_match('~^(\d{1,6})(?:/(\d\d))?$~', $text, $m)) {
        return [isset($m[2]) ? 2000 + (int) $m[2] : $year, (int) $m[1]];
    }
    $letter = ['poptavka' => 'P', 'horrman' => 'H', 'servis' => 'S'][$section] ?? null;
    if ($letter && preg_match("~^(?:$letter(\d\d)-)?(\d{1,6})$~", $text, $m)) {
        return [$m[1] !== '' ? 2000 + (int) $m[1] : $year, (int) $m[2]];
    }
    throw new UserError('Číslo „' . $text . '“ nemá správný tvar.');
}

function assert_number_free(string $section, int $year, int $seq, int $except = 0): void
{
    [$y, $s, $where] = $section === 'poptavka' ? ['inq_year', 'inq_seq', '1'] : ['seq_year', 'seq', "section = '$section'"];
    $id = val("SELECT id FROM cases WHERE $where AND $y = ? AND $s = ? AND id <> ?", [$year, $seq, $except]);
    if ($id) {
        throw new UserError('Číslo ' . format_number($section, $year, $seq) . ' už je použité.');
    }
}

/* ---------- Cases ---------- */

function log_event(int $case, string $text, string $kind = 'zmena'): void
{
    insert('events', [
        'case_id' => $case, 'user_id' => current_user()['id'] ?? null,
        'kind' => $kind, 'text' => $text, 'at' => date('Y-m-d H:i:s'),
    ]);
}

function get_case(int $id): ?array
{
    return row('SELECT * FROM cases WHERE id = ? AND deleted = 0', [$id]);
}

function save_case(?array $old, string $section, array $data, array $installers, string $number = ''): int
{
    return tx(function () use ($old, $section, $data, $installers, $number) {
        $id = (int) ($old['id'] ?? 0);
        [$y, $s] = $section === 'poptavka' ? ['inq_year', 'inq_seq'] : ['seq_year', 'seq'];
        if ($number !== '' && !($old && $number === case_number($old))) {
            [$year, $seq] = parse_number($section, $number, $old ? (int) $old[$y] : (int) substr($data['received_on'], 0, 4));
            assert_number_free($section, $year, $seq, $id);
            $data += [$y => $year, $s => $seq];
        } elseif (!$old) {
            $year = (int) substr($data['received_on'], 0, 4);
            $data += [$y => $year, $s => next_seq($section, $year)];
        }
        if ($old) {
            $rev = (int) val('SELECT rev FROM cases WHERE id = ?', [$id]);
            if ($rev !== (int) $old['rev']) {
                throw new UserError('Záznam mezitím upravil někdo jiný. Otevřete ho znovu, ať jeho změny nepřepíšete.');
            }
            update('cases', $id, $data + ['rev' => $rev + 1]);
            log_event($id, 'Upraveny údaje');
        } else {
            $id = insert('cases', $data + ['section' => $section, 'created_at' => date('Y-m-d H:i:s')]);
            log_event($id, SECTIONS[$section]['new']);
        }
        q('DELETE FROM case_users WHERE case_id = ?', [$id]);
        foreach (array_unique($installers) as $u) {
            q('INSERT INTO case_users (case_id, user_id) SELECT ?, id FROM users WHERE id = ?', [$id, $u]);
        }
        return $id;
    });
}

/** Turns an enquiry into a job, or moves a job to another section. Everything entered so far stays. */
function convert_case(int $id, string $target): void
{
    if (!isset(SECTIONS[$target]) || $target === 'poptavka') {
        throw new UserError('Vyberte, kam se má záznam převést.');
    }
    tx(function () use ($id, $target) {
        $c = get_case($id) ?? throw new UserError('Záznam neexistuje.');
        if ($c['section'] === $target) {
            return;
        }
        $from = SECTIONS[$c['section']]['one'] . ' ' . case_number($c);
        $year = (int) date('Y');
        $c = ['section' => $target, 'seq_year' => $year, 'seq' => next_seq($target, $year), 'cancelled' => 0];
        update('cases', $id, $c);
        log_event($id, "$from → " . SECTIONS[$target]['one'] . ' ' . case_number($c));
    });
}

function set_step(int $id, string $step, ?string $date): void
{
    tx(function () use ($id, $step, $date) {
        $c = get_case($id) ?? throw new UserError('Záznam neexistuje.');
        $label = steps_of($c['section'])[$step] ?? throw new UserError('Neznámý krok.');
        if ($date === null) {
            q('DELETE FROM case_steps WHERE case_id = ? AND step = ?', [$id, $step]);
            log_event($id, "Zrušen krok: $label");
            return;
        }
        q('INSERT INTO case_steps (case_id, step, on_date) VALUES (?, ?, ?)
           ON CONFLICT (case_id, step) DO UPDATE SET on_date = excluded.on_date', [$id, $step, $date]);
        if ($step === 'objednano') {
            q('UPDATE purchases SET ordered_on = ? WHERE case_id = ? AND ordered_on IS NULL', [$date, $id]);
        }
        log_event($id, "$label " . d($date));
    });
}

/** Ticks "ordered" and "supplier invoice" once the purchase rows say so. Never unticks anything. */
function sync_purchase_steps(int $id): void
{
    $steps = array_column(rows('SELECT step FROM case_steps WHERE case_id = ?', [$id]), 'step');
    $c = get_case($id);
    if (!$c || $c['section'] === 'poptavka') {
        return;
    }
    $p = row("SELECT count(*) n, count(ordered_on) ordered, sum(invoice_no <> '') invoiced,
                     max(ordered_on) o, max(invoice_on) i FROM purchases WHERE case_id = ?", [$id]);
    if ($p['n'] > 0 && $p['ordered'] == $p['n'] && !in_array('objednano', $steps, true)) {
        set_step($id, 'objednano', $p['o']);
    }
    if ($p['n'] > 0 && $p['invoiced'] == $p['n'] && !in_array('fap', $steps, true)) {
        set_step($id, 'fap', $p['i'] ?? date('Y-m-d'));
    }
}

/** Adds what lists and the detail need: number, steps, status, installers, suppliers. */
function enrich(array $cases): array
{
    if (!$cases) {
        return [];
    }
    $ids = implode(',', array_map(fn($c) => (int) $c['id'], $cases));
    $steps = $people = $suppliers = $items = [];
    foreach (rows("SELECT * FROM case_steps WHERE case_id IN ($ids)") as $r) {
        $steps[$r['case_id']][$r['step']] = $r['on_date'];
    }
    foreach (rows("SELECT cu.case_id, u.* FROM case_users cu JOIN users u ON u.id = cu.user_id WHERE cu.case_id IN ($ids) ORDER BY u.name") as $r) {
        $people[$r['case_id']][] = $r;
    }
    foreach (rows("SELECT DISTINCT p.case_id, s.name FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.case_id IN ($ids) ORDER BY p.id") as $r) {
        $suppliers[$r['case_id']][] = $r['name'];
    }
    foreach (rows("SELECT case_id, name, category, qty FROM items WHERE case_id IN ($ids) ORDER BY id") as $r) {
        $items[$r['case_id']][] = ($r['qty'] > 1 ? $r['qty'] . '× ' : '') . ($r['name'] ?: CATEGORIES[$r['category']]);
    }
    return array_map(function ($c) use ($steps, $people, $suppliers, $items) {
        $c['number'] = case_number($c);
        $c['steps'] = $steps[$c['id']] ?? [];
        $c['people'] = $people[$c['id']] ?? [];
        $c['suppliers'] = $suppliers[$c['id']] ?? [];
        $c['item_names'] = $items[$c['id']] ?? [];
        [$c['status'], $c['tone']] = status_of($c);
        return $c;
    }, $cases);
}

function status_of(array $c): array
{
    if ($c['cancelled']) {
        return ['Zrušeno', 'off'];
    }
    $defs = steps_of($c['section']);
    if (isset($c['steps']['dokonceno'], $defs['dokonceno'])) {
        return isset($c['steps']['zaplaceno'])
            ? [$defs['dokonceno'], 'done']
            : [$defs['dokonceno'] . ', nezaplaceno', 'warn'];
    }
    $label = null;
    foreach ($defs as $key => $name) {
        if (isset($c['steps'][$key])) {
            $label = $name;
        }
    }
    return $label ? [$label, 'run'] : ['Nové', 'new'];
}

/** @return array{0: array, 1: int} page of cases and the total count */
function find_cases(string $section, array $f, int $page = 1, int $per = 50): array
{
    $where = ['c.deleted = 0'];
    $args = [];
    $defs = filters($section);
    $words = preg_split('/\s+/', fold($f['q'] ?? ''), -1, PREG_SPLIT_NO_EMPTY);
    // A search without a chosen filter looks everywhere, finished jobs included.
    $state = $f['stav'] ?? '';
    if (isset($defs[$state])) {
        $where[] = '(' . $defs[$state][1] . ')';
    } elseif (!$words) {
        $where[] = '(' . $defs['aktivni'][1] . ')';
    }
    if ($section !== '' && !($section === 'poptavka' && $state === 'prevedene')) {
        $where[] = 'c.section = ?';
        $args[] = $section;
    }
    if (isset(CATEGORIES[$f['kat'] ?? ''])) {
        $where[] = '(c.category = ? OR EXISTS (SELECT 1 FROM items i WHERE i.case_id = c.id AND i.category = ?))';
        array_push($args, $f['kat'], $f['kat']);
        if ($f['kat'] === 'vrata' && isset(SUBTYPES[$f['typ'] ?? ''])) {
            $where[] = "((c.category = 'vrata' AND c.subtype = ?) OR EXISTS (SELECT 1 FROM items i WHERE i.case_id = c.id AND i.category = 'vrata' AND i.subtype = ?))";
            array_push($args, $f['typ'], $f['typ']);
        }
    }
    if ((int) ($f['kdo'] ?? 0)) {
        $where[] = 'EXISTS (SELECT 1 FROM case_users cu WHERE cu.case_id = c.id AND cu.user_id = ?)';
        $args[] = (int) $f['kdo'];
    }
    if ((int) ($f['dod'] ?? 0)) {
        $where[] = 'EXISTS (SELECT 1 FROM purchases p WHERE p.case_id = c.id AND p.supplier_id = ?)';
        $args[] = (int) $f['dod'];
    }
    foreach ($words as $w) {
        $where[] = "(instr(fold(c.customer || ' ' || c.contact || ' ' || c.email || ' ' || c.address || ' ' || c.description || ' ' || c.invoice_no || ' ' || replace(c.phone, ' ', '')
              || ' ' || coalesce(c.seq, '') || ' ' || " . number_sql() . "), ?) > 0
            OR EXISTS (SELECT 1 FROM items i WHERE i.case_id = c.id AND instr(fold(i.name || ' ' || i.place || ' ' || i.note), ?) > 0)
            OR EXISTS (SELECT 1 FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.case_id = c.id AND instr(fold(s.name || ' ' || p.invoice_no), ?) > 0))";
        array_push($args, $w, $w, $w);
    }
    $sql = 'FROM cases c WHERE ' . implode(' AND ', $where);
    $total = (int) val("SELECT count(*) $sql", $args);
    $list = rows("SELECT c.* $sql ORDER BY coalesce(c.seq_year, c.inq_year) DESC, " .
        ($section === '' ? 'c.received_on DESC, c.id DESC' : 'coalesce(c.seq, c.inq_seq) DESC') .
        ' LIMIT ? OFFSET ?', [...$args, $per, ($page - 1) * $per]);
    return [enrich($list), $total];
}

function number_sql(): string
{
    return "coalesce(CASE c.section WHEN 'horrman' THEN 'h' WHEN 'servis' THEN 's' ELSE '' END || printf('%02d-%03d', c.seq_year % 100, c.seq), '')
        || ' ' || coalesce(printf('p%02d-%03d', c.inq_year % 100, c.inq_seq), '')";
}

/* ---------- Suppliers ---------- */

/** Returns the id of the chosen supplier, creating a newly typed one. */
function supplier_from_form(array $in): ?int
{
    $name = trim((string) ($in['supplier_new'] ?? ''));
    if (($in['supplier'] ?? '') === 'new' && $name !== '') {
        foreach (rows('SELECT id, name FROM suppliers') as $s) {
            if (fold($s['name']) === fold($name)) {
                return (int) $s['id'];
            }
        }
        return insert('suppliers', ['name' => $name]);
    }
    $id = (int) ($in['supplier'] ?? 0);
    return $id && val('SELECT 1 FROM suppliers WHERE id = ?', [$id]) ? $id : null;
}

/* ---------- Photos ---------- */

/** Stores uploaded pictures, re-encoded so that nothing but image data gets in. Returns how many were saved. */
function store_photos(int $case, ?int $item, array $files): int
{
    $saved = 0;
    foreach ((array) ($files['tmp_name'] ?? []) as $i => $tmp) {
        $err = ((array) $files['error'])[$i];
        if ($err === UPLOAD_ERR_NO_FILE) {
            continue;
        }
        if ($err !== UPLOAD_ERR_OK) {
            throw new UserError('Fotku se nepodařilo nahrát, je příliš velká.');
        }
        $name = save_image($tmp);
        insert('photos', ['case_id' => $case, 'item_id' => $item, 'file' => $name, 'created_at' => date('Y-m-d H:i:s')]);
        $saved++;
    }
    return $saved;
}

function save_image(string $tmp): string
{
    $info = @getimagesize($tmp);
    $ok = $info && in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) && $info[0] * $info[1] <= 30_000_000;
    if (!$ok) {
        throw new UserError('Tohle není fotka ve formátu JPG, PNG nebo WebP.');
    }
    ini_set('memory_limit', '256M');
    $img = @imagecreatefromstring((string) file_get_contents($tmp));
    if (!$img) {
        throw new UserError('Fotku se nepodařilo přečíst.');
    }
    $exif = $info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data') ? @exif_read_data($tmp) : [];
    $turn = [3 => 180, 6 => -90, 8 => 90][$exif['Orientation'] ?? 0] ?? 0;
    if ($turn) {
        $img = imagerotate($img, $turn, 0);
    }
    $name = bin2hex(random_bytes(16)) . '.jpg';
    foreach (['' => 2000, 't_' => 360] as $prefix => $max) {
        $w = imagesx($img);
        $h = imagesy($img);
        $k = min(1, $max / max($w, $h));
        $out = imagecreatetruecolor(max(1, (int) round($w * $k)), max(1, (int) round($h * $k)));
        imagefill($out, 0, 0, imagecolorallocate($out, 255, 255, 255));
        imagecopyresampled($out, $img, 0, 0, 0, 0, imagesx($out), imagesy($out), $w, $h);
        if (!imagejpeg($out, data_dir() . "/photos/$prefix$name", 84)) {
            throw new UserError('Fotku se nepodařilo uložit.');
        }
    }
    return $name;
}

function delete_photos(string $where, array $args): void
{
    foreach (rows("SELECT id, file FROM photos WHERE $where", $args) as $p) {
        q('DELETE FROM photos WHERE id = ?', [$p['id']]);
        @unlink(data_dir() . '/photos/' . $p['file']);
        @unlink(data_dir() . '/photos/t_' . $p['file']);
    }
}
