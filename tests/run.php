<?php
// php tests/run.php
declare(strict_types=1);
date_default_timezone_set('Europe/Prague');
mb_internal_encoding('UTF-8');
$dir = sys_get_temp_dir() . '/crm-test-' . getmypid();
putenv("CRM_DATA=$dir");
foreach (['db', 'model', 'web'] as $f) {
    require __DIR__ . "/../app/$f.php";
}

$failed = 0;
function same(mixed $want, mixed $got, string $what): void
{
    global $failed;
    if ($want !== $got) {
        $failed++;
        echo "CHYBA  $what\n  čekáno: " . var_export($want, true) . "\n  je:     " . var_export($got, true) . "\n";
    }
}
function fails(callable $fn, string $what): void
{
    try {
        $fn();
        same('UserError', 'nic', $what);
    } catch (UserError) {
    }
}
function make(string $section, array $data = [], string $number = '', array $who = []): int
{
    return save_case(null, $section, $data + ['customer' => 'Testovací Žofie', 'category' => 'vrata', 'subtype' => 'servis', 'received_on' => date('Y-m-d')], $who, $number);
}
$num = fn(int $id) => case_number(get_case($id));
$state = fn(int $id) => enrich([get_case($id)])[0]['status'];
$ids = fn(string $s, array $f) => array_column(find_cases($s, $f)[0], 'id');
$yy = date('y');
$last = (int) date('Y') - 1;

// Numbers continue from paper, per section
set_setting('last_zakazka', '508');
set_setting('last_horrman', '130');
set_setting('last_year', date('Y'));
$z = make('zakazka');
same('509', $num($z), 'zakázka navazuje na papír');
same("H$yy-131", $num(make('horrman')), 'Hörmann navazuje na papír');
same("S$yy-001", $num(make('servis')), 'servis od 1');
$old = make('zakazka', ['received_on' => "$last-05-05"], '77');
same('77/' . sprintf('%02d', $last % 100), $num($old), 'ručně zadané číslo z minulého roku');
fails(fn() => make('zakazka', [], '509'), 'obsazené číslo');
fails(fn() => make('horrman', [], 'X1'), 'nesmyslné číslo');
same('510', $num(make('zakazka')), 'nepovedené založení nespotřebuje číslo');
set_setting('yearly_zakazka', '0');
same(511, next_seq('zakazka', (int) date('Y') + 1), 'průběžná řada přes roky');
set_setting('yearly_zakazka', '1');
same(1, next_seq('zakazka', (int) date('Y') + 1), 'řada od 1 v novém roce');

// Enquiry → job keeps everything
$p = make('poptavka', ['description' => 'Skřípou vrata'], '', [2, 3]);
$item = insert('items', ['case_id' => $p, 'category' => 'vnitrni', 'name' => 'Plisé', 'width' => 900, 'height' => 1400]);
insert('purchases', ['case_id' => $p, 'supplier_id' => 1, 'ordered_on' => '2026-01-05']);
set_step($p, 'zamereno', '2026-01-02');
same("P$yy-001", $num($p), 'číslo poptávky');
convert_case($p, 'servis');
sync_purchase_steps($p);
$c = enrich([get_case($p)])[0];
same("S$yy-002", $c['number'], 'číslo po převodu');
same(2, count($c['people']), 'montéři zůstali');
same(['Plisé'], $c['item_names'], 'produkty zůstaly');
same('2026-01-02', $c['steps']['zamereno'], 'zaměření zůstalo');
same('2026-01-05', $c['steps']['objednano'], 'objednáno podle nákupu');
same(true, in_array($p, $ids('poptavka', ['stav' => 'prevedene'])), 'převedená je dohledatelná v poptávkách');
same(false, in_array($p, $ids('poptavka', [])), 'převedená není mezi otevřenými');
fails(fn() => convert_case($p, 'poptavka'), 'převod zpět na poptávku');

// Supplier invoices: the step is ticked only when all of them arrived
insert('purchases', ['case_id' => $z, 'supplier_id' => 1, 'ordered_on' => '2026-02-01', 'invoice_no' => '8009', 'invoice_on' => '2026-02-10']);
$second = insert('purchases', ['case_id' => $z, 'supplier_id' => 2, 'ordered_on' => '2026-02-02']);
sync_purchase_steps($z);
same('Objednáno', $state($z), 'jedna ze dvou faktur chybí');
same(true, in_array($z, $ids('zakazka', ['stav' => 'fap'])), 'filtr čeká na fakturu');
update('purchases', $second, ['invoice_no' => '990', 'invoice_on' => '2026-02-20']);
sync_purchase_steps($z);
same('Faktura od dodavatele', $state($z), 'všechny faktury přišly');

// Unpaid
set_step($z, 'dokonceno', date('Y-m-d'));
same('Dokončeno, nezaplaceno', $state($z), 'dokončeno bez platby');
same([$z], $ids('zakazka', ['stav' => 'nezaplaceno']), 'filtr nezaplaceno');
set_step($z, 'zaplaceno', date('Y-m-d'));
same('Dokončeno', $state($z), 'dokončeno a zaplaceno');
same([], $ids('zakazka', ['stav' => 'nezaplaceno']), 'zaplacené zmizí z filtru');

// Search
same([$z], $ids('', ['q' => '8009']), 'hledání podle FAP');
same(true, in_array($p, $ids('', ['q' => 'zofie PLISE'])), 'hledání bez diakritiky');
same([$p], $ids('', ['q' => "s$yy-002"]), 'hledání podle čísla');
same([$p], $ids('servis', ['kat' => 'vnitrni']), 'kategorie podle produktu');

// Two people editing the same record
$a = get_case($z);
$fields = ['customer' => 'Nový', 'category' => 'vrata', 'received_on' => date('Y-m-d')];
save_case($a, 'zakazka', $fields, []);
fails(fn() => save_case($a, 'zakazka', $fields, []), 'přepsání cizí změny');

array_map('unlink', glob("$dir/*.*"));
@rmdir("$dir/photos");
@rmdir($dir);
echo $failed ? "Chyb: $failed\n" : "Vše v pořádku.\n";
exit($failed ? 1 : 0);
