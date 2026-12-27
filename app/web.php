<?php
declare(strict_types=1);

const COOKIE = 'crm';
const SESSION_DAYS = 60;

function e(mixed $s): string
{
    return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Address prefix, so the app also works in a subfolder. */
function base(): string
{
    static $base = null;
    if ($base === null) {
        $base = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
        $path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
        if (str_ends_with($base, '/public') && !str_starts_with($path, "$base/")) {
            $base = substr($base, 0, -7);
        }
    }
    return $base;
}

function url(string $path = '', array $query = []): string
{
    $query = array_filter($query, fn($v) => $v !== '' && $v !== null);
    return base() . '/' . $path . ($query ? '?' . http_build_query($query) : '');
}

function asset(string $file): string
{
    return url("assets/$file") . '?v=' . filemtime(__DIR__ . "/../public/assets/$file");
}

function redirect(string $path): never
{
    header('Location: ' . url($path), true, 303);
    exit;
}

function is_https(): bool
{
    return ($_SERVER['HTTPS'] ?? 'off') !== 'off' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

/* ---------- Formatting ---------- */

/** 2026-11-04 → 4. 11. (with the year when it isn't the current one) */
function d(?string $date): string
{
    if (!$date) {
        return '';
    }
    $t = strtotime($date);
    return date(date('Y', $t) === date('Y') ? 'j. n.' : 'j. n. Y', $t);
}

function day_name(string $date): string
{
    $days = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];
    $diff = (int) round((strtotime($date) - strtotime(date('Y-m-d'))) / 86400);
    return match ($diff) { 0 => 'Dnes', 1 => 'Zítra', default => mb_convert_case($days[(int) date('w', strtotime($date))], MB_CASE_TITLE) } . ' ' . d($date);
}

function kc(?int $n): string
{
    return $n === null ? '' : number_format($n, 0, ',', "\u{a0}") . "\u{a0}Kč";
}

/** 1 zakázka, 2 zakázky, 5 zakázek */
function plural(int $n, string $one, string $few, string $many): string
{
    return "$n " . ($n === 1 ? $one : ($n >= 2 && $n <= 4 ? $few : $many));
}

/* ---------- Reading forms ---------- */

function in(string $key, int $max = 300): string
{
    $v = $_POST[$key] ?? '';
    return is_string($v) ? mb_substr(trim(str_replace("\r\n", "\n", $v)), 0, $max) : '';
}

function in_date(string $key): ?string
{
    $v = in($key);
    if ($v === '') {
        return null;
    }
    $t = DateTime::createFromFormat('!Y-m-d', $v);
    if (!$t || $t->format('Y-m-d') !== $v) {
        throw new UserError('Datum nemá správný tvar.');
    }
    return $v;
}

function in_int(string $key, string $label): ?int
{
    $v = preg_replace('/[\s\x{a0}]|Kč|,-$/u', '', in($key));
    if ($v === '') {
        return null;
    }
    if (!preg_match('/^\d{1,8}$/', $v)) {
        throw new UserError("$label: zadejte celé číslo.");
    }
    return (int) $v;
}

function in_category(): array
{
    $cat = in('category');
    if (!isset(CATEGORIES[$cat])) {
        throw new UserError('Vyberte kategorii.');
    }
    $sub = $cat === 'vrata' && isset(SUBTYPES[in('subtype')]) ? in('subtype') : '';
    return ['category' => $cat, 'subtype' => $sub];
}

/* ---------- Signing in ---------- */

function session_row(): ?array
{
    static $s = false;
    if ($s === false) {
        $token = $_COOKIE[COOKIE] ?? '';
        $s = is_string($token) && $token !== '' ? row(
            'SELECT s.*, u.name, u.mark, u.color, u.is_admin, u.is_installer, u.login FROM sessions s
             JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.active = 1',
            [hash('sha256', $token), time()]
        ) : null;
    }
    return $s;
}

function current_user(): ?array
{
    if (PHP_SAPI === 'cli') {
        return null;
    }
    $s = session_row();
    return $s ? ['id' => (int) $s['user_id']] + $s : null;
}

function sign_in(int $user): void
{
    q('DELETE FROM sessions WHERE expires < ?', [time()]);
    $token = bin2hex(random_bytes(32));
    $expires = time() + SESSION_DAYS * 86400;
    insert('sessions', ['token' => hash('sha256', $token), 'user_id' => $user, 'expires' => $expires]);
    setcookie(COOKIE, $token, ['expires' => $expires, 'path' => base() . '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => is_https()]);
}

function csrf(): string
{
    return hash_hmac('sha256', 'csrf', (string) ($_COOKIE[COOKIE] ?? ''));
}

function flash(string $text): void
{
    q('UPDATE sessions SET flash = ? WHERE token = ?', [$text, session_row()['token'] ?? '']);
}

function take_flash(): string
{
    $text = session_row()['flash'] ?? '';
    if ($text !== '') {
        flash('');
    }
    return $text;
}

function need_admin(): void
{
    if (!current_user()['is_admin']) {
        throw new UserError('Tohle může jen správce.');
    }
}

function check_password_rules(string $p): string
{
    if (mb_strlen($p) < 8) {
        throw new UserError('Heslo musí mít aspoň 8 znaků.');
    }
    return password_hash($p, PASSWORD_DEFAULT);
}

/* ---------- Output ---------- */

function view(string $name, array $vars = [], string $title = '', string $nav = ''): never
{
    extract($vars);
    ob_start();
    require __DIR__ . "/views/$name.php";
    $content = ob_get_clean();
    require __DIR__ . '/views/layout.php';
    exit;
}

function not_found(): never
{
    http_response_code(404);
    view('message', ['heading' => 'Tady nic není', 'text' => 'Záznam neexistuje nebo byl smazán.'], 'Nenalezeno');
}

function form(string $action, string $attrs = ''): string
{
    return '<form method="post" action="' . e(url($action)) . '" ' . $attrs . '><input type="hidden" name="csrf" value="' . csrf() . '">';
}

function icon(string $name): string
{
    $paths = [
        'prehled' => '<path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4"/>',
        'poptavka' => '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
        'zakazka' => '<path d="M6 4h12v17H6zM9 9h6M9 13h6M9 17h3"/>',
        'horrman' => '<path d="M3 21V9l9-5 9 5v12M7 21v-9h10v9M7 15h10M7 18h10"/>',
        'servis' => '<path d="M14.5 6.5a4 4 0 0 1 5-1.5l-2.6 2.6 1.5 1.5L21 6.500a4 4 0 0 1-5.5 5L8 19a2.1 2.1 0 0 1-3-3l7.5-7.500a4 4 0 0 1 2-2z"/>',
        'vnitrni' => '<path d="M4 4h16M5 8h14M5 12h14M5 16h14M12 16v4"/>',
        'venkovni' => '<path d="M4 4h16v16H4zM4 8h16M4 11h16M4 14h16"/>',
        'vrata' => '<path d="M3 21V8l9-5 9 5v13M7 21V11h10v10M7 14h10M7 17h10"/>',
        'ostatni' => '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
        'plus' => '<path d="M12 5v14M5 12h14"/>',
        'hledat' => '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
        'telefon' => '<path d="M5 4h4l2 5-2.5 1.500a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
        'mapa' => '<path d="M12 21s7-6.2 7-11.500a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
        'mail' => '<path d="M3 6h18v13H3zM3 7l9 7 9-7"/>',
        'foto' => '<path d="M4 8h4l1.5-3h5L16 8h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
        'check' => '<path d="m5 12.5 4.5 4.500L19 7.5"/>',
        'vic' => '<path d="M4 7h16M4 12h16M4 17h16"/>',
        'sipka' => '<path d="M5 12h14M13 6l6 6-6 6"/>',
    ];
    return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' . $paths[$name] . '</svg>';
}

function badge(array $u): string
{
    return '<span class="mark" style="--c:' . e($u['color']) . '" title="' . e($u['name']) . '">' . e($u['mark'] ?: mb_substr($u['name'], 0, 1)) . '</span>';
}

/** Steps drawn as blind slats: closed ones are done. */
function slats(array $c): string
{
    $html = '';
    foreach (steps_of($c['section']) as $key => $label) {
        $on = isset($c['steps'][$key]);
        $html .= '<i class="' . ($on ? 'on' : '') . '" title="' . e($label . ($on ? ' ' . d($c['steps'][$key]) : '')) . '"></i>';
    }
    return '<span class="slats" aria-hidden="true">' . $html . '</span>';
}

function category_label(array $r): string
{
    return CATEGORIES[$r['category']] . ($r['subtype'] ? ', ' . mb_strtolower(SUBTYPES[$r['subtype']]) : '');
}

function category_fields(string $cat, string $sub): string
{
    $html = '<fieldset class="pick"><legend>Kategorie</legend><div class="cats">';
    foreach (CATEGORIES as $k => $label) {
        $html .= '<label><input type="radio" name="category" value="' . $k . '" required ' . ($k === $cat ? 'checked' : '') . '><span>' . icon($k) . e($label) . '</span></label>';
    }
    $html .= '</div><div class="subs">';
    foreach (SUBTYPES as $k => $label) {
        $html .= '<label><input type="radio" name="subtype" value="' . $k . '" ' . ($k === $sub ? 'checked' : '') . '><span>' . e($label) . '</span></label>';
    }
    return $html . '</div></fieldset>';
}

function supplier_field(int $selected = 0, bool $required = false): string
{
    $html = '<label class="f"><span>Dodavatel</span><select name="supplier" data-supplier ' . ($required ? 'required' : '') . '><option value="">' . ($required ? 'Vyberte' : 'Zatím nevím') . '</option>';
    foreach (rows('SELECT id, name FROM suppliers WHERE active = 1 OR id = ? ORDER BY fold(name)', [$selected]) as $s) {
        $html .= '<option value="' . $s['id'] . '" ' . ($s['id'] == $selected ? 'selected' : '') . '>' . e($s['name']) . '</option>';
    }
    return $html . '<option value="new">+ Přidat nového</option></select></label>'
        . '<label class="f" data-supplier-new hidden><span>Název nového dodavatele</span><input name="supplier_new" maxlength="80"></label>';
}
