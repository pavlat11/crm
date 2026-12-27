<?php
declare(strict_types=1);

// Built-in PHP server: let it serve files from public/ itself.
if (PHP_SAPI === 'cli-server' && is_file(__DIR__ . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH))) {
    return false;
}

mb_internal_encoding('UTF-8');
date_default_timezone_set('Europe/Prague');
ini_set('display_errors', '0');
require __DIR__ . '/../app/db.php';
require __DIR__ . '/../app/model.php';
require __DIR__ . '/../app/web.php';
require __DIR__ . '/../app/actions.php';

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'");
header('Cache-Control: private, no-store');

try {
    $path = trim(substr(rawurldecode((string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)), strlen(base())), '/');
    dispatch($_SERVER['REQUEST_METHOD'], $path);
} catch (UserError $e) {
    http_response_code(422);
    view('message', ['heading' => 'Tohle se nepovedlo', 'text' => $e->getMessage(), 'back' => true], 'Chyba');
} catch (Throwable $e) {
    error_log((string) $e);
    http_response_code(500);
    echo '<!doctype html><meta charset="utf-8"><title>Chyba</title><p>Něco se pokazilo. Zkuste to prosím znovu. Pokud to nepomůže, podrobnosti jsou v chybovém logu serveru.</p>';
}
