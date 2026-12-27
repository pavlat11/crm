<?php
declare(strict_types=1);

/** Folder with the database and photos. Must never be reachable from the web. */
function data_dir(): string
{
    static $dir = null;
    if ($dir === null) {
        $config = is_file(__DIR__ . '/../config.php') ? require __DIR__ . '/../config.php' : [];
        $dir = rtrim(getenv('CRM_DATA') ?: ($config['data_dir'] ?? __DIR__ . '/../data'), '/');
        if (!is_dir("$dir/photos") && !@mkdir("$dir/photos", 0770, true)) {
            throw new RuntimeException("Do složky $dir nejde zapisovat.");
        }
    }
    return $dir;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $pdo = new PDO('sqlite:' . data_dir() . '/crm.sqlite', null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $pdo->exec('PRAGMA busy_timeout = 8000');
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->sqliteCreateFunction('fold', 'fold', 1);
        migrate($pdo);
    }
    return $pdo;
}

/** Runs $fn in a write transaction. The lock is taken up front, so numbers can't be handed out twice. */
function tx(callable $fn): mixed
{
    static $depth = 0;
    if ($depth > 0) {
        return $fn();
    }
    db()->exec('BEGIN IMMEDIATE');
    $depth++;
    try {
        $result = $fn();
        db()->exec('COMMIT');
        return $result;
    } catch (Throwable $e) {
        db()->exec('ROLLBACK');
        throw $e;
    } finally {
        $depth--;
    }
}

function q(string $sql, array $args = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($args);
    return $st;
}

function row(string $sql, array $args = []): ?array
{
    return q($sql, $args)->fetch() ?: null;
}

function rows(string $sql, array $args = []): array
{
    return q($sql, $args)->fetchAll();
}

function val(string $sql, array $args = []): mixed
{
    $v = q($sql, $args)->fetchColumn();
    return $v === false ? null : $v;
}

function insert(string $table, array $data): int
{
    $cols = implode(',', array_keys($data));
    $marks = implode(',', array_fill(0, count($data), '?'));
    q("INSERT INTO $table ($cols) VALUES ($marks)", array_values($data));
    return (int) db()->lastInsertId();
}

function update(string $table, int $id, array $data): void
{
    $set = implode(',', array_map(fn($c) => "$c = ?", array_keys($data)));
    q("UPDATE $table SET $set WHERE id = ?", [...array_values($data), $id]);
}

/** Lowercase without diacritics, so that "zaluzie" finds "Žaluzie". */
function fold(?string $s): string
{
    static $map = null;
    $map ??= array_combine(
        mb_str_split('áäčďéěëíľĺňóôöřŕšťúůüýž'),
        str_split('aacdeeeillnooorrstuuuyz')
    );
    return strtr(mb_strtolower((string) $s), $map);
}

function migrate(PDO $pdo): void
{
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() >= 1) {
        return;
    }
    $pdo->exec('BEGIN IMMEDIATE');
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() >= 1) {
        $pdo->exec('COMMIT');
        return;
    }
    $pdo->exec(<<<'SQL'
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    -- People. An installer without a login can still be assigned to jobs.
    CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        mark TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#3d5a80',
        login TEXT UNIQUE COLLATE NOCASE,
        password TEXT,
        is_admin INTEGER NOT NULL DEFAULT 0,
        is_installer INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        flash TEXT NOT NULL DEFAULT '',
        expires INTEGER NOT NULL
    );
    CREATE TABLE login_failures (who TEXT NOT NULL, at INTEGER NOT NULL);

    CREATE TABLE suppliers (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1
    );

    -- One record for its whole life: an enquiry becomes a job by changing section.
    CREATE TABLE cases (
        id INTEGER PRIMARY KEY,
        section TEXT NOT NULL,
        inq_year INTEGER, inq_seq INTEGER,
        seq_year INTEGER, seq INTEGER,
        category TEXT NOT NULL,
        subtype TEXT NOT NULL DEFAULT '',
        customer TEXT NOT NULL,
        contact TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        received_on TEXT NOT NULL,
        planned_on TEXT,
        planned_time TEXT,
        price INTEGER,
        invoice_no TEXT NOT NULL DEFAULT '',
        cancelled INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0,
        rev INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX cases_number ON cases (section, seq_year, seq) WHERE seq IS NOT NULL;
    CREATE UNIQUE INDEX cases_inquiry ON cases (inq_year, inq_seq) WHERE inq_seq IS NOT NULL;
    CREATE INDEX cases_planned ON cases (planned_on);

    CREATE TABLE case_users (
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (case_id, user_id)
    );
    CREATE TABLE case_steps (
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        step TEXT NOT NULL,
        on_date TEXT NOT NULL,
        PRIMARY KEY (case_id, step)
    );
    CREATE TABLE items (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        subtype TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL DEFAULT '',
        place TEXT NOT NULL DEFAULT '',
        width INTEGER, height INTEGER,
        qty INTEGER NOT NULL DEFAULT 1,
        note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX items_case ON items (case_id);
    CREATE TABLE photos (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
        file TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE INDEX photos_case ON photos (case_id);
    -- One row = one order at a supplier with its incoming invoice (FAP).
    CREATE TABLE purchases (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
        ordered_on TEXT,
        invoice_no TEXT NOT NULL DEFAULT '',
        invoice_on TEXT,
        note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX purchases_case ON purchases (case_id);
    CREATE TABLE payments (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        paid_on TEXT NOT NULL,
        amount INTEGER NOT NULL,
        method TEXT NOT NULL DEFAULT 'hotove',
        note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX payments_case ON payments (case_id);
    CREATE TABLE events (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        kind TEXT NOT NULL,
        text TEXT NOT NULL,
        at TEXT NOT NULL
    );
    CREATE INDEX events_case ON events (case_id);
    SQL);
    $st = $pdo->prepare('INSERT INTO suppliers (name) VALUES (?)');
    foreach (['Alfa', 'Alupra', 'Climax', 'Hörmann', 'Suys', 'Trido'] as $name) {
        $st->execute([$name]);
    }
    // Installers known from the paper forms only by their letter; rename them in Settings.
    $st = $pdo->prepare('INSERT INTO users (name, mark, color, is_installer) VALUES (?, ?, ?, 1)');
    foreach (['A' => '#8a5a00', 'B' => '#c2410c', 'G' => '#b0307a', 'M' => '#2f7d32', 'V' => '#1f6fa8'] as $mark => $color) {
        $st->execute(["Montér $mark", $mark, $color]);
    }
    $pdo->exec('PRAGMA user_version = 1');
    $pdo->exec('COMMIT');
}
