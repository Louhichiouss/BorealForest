<?php
declare(strict_types=1);

$config = require 'C:/Users/MSI/Documents/BorealForest/.borealforest-local/verification/qa-clone-config.php';
$base = 'http://127.0.0.1:8082/borealforest-api/';
$cookie = '';
$csrf = '';

function requestApi(string $method, string $path, ?array $body = null): array
{
    global $base, $cookie, $csrf;
    $headers = ['Origin: http://127.0.0.1:4201', 'Accept: application/json'];
    if ($cookie !== '') $headers[] = 'Cookie: ' . $cookie;
    if ($method === 'POST') {
        $headers[] = 'Content-Type: application/json';
        if ($csrf !== '') $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    $options = ['http'=>['method'=>$method, 'header'=>implode("\r\n", $headers), 'ignore_errors'=>true, 'timeout'=>12]];
    if ($body !== null) $options['http']['content'] = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $context = stream_context_create($options);
    $raw = @file_get_contents($base . $path, false, $context);
    $headersSeen = $http_response_header ?? [];
    $status = 0;
    foreach ($headersSeen as $header) {
        if (preg_match('/^HTTP\/\S+\s+(\d{3})/', $header, $m)) $status = (int)$m[1];
        if (stripos($header, 'Set-Cookie: BOREALFORESTSESSID=') === 0 && preg_match('/BOREALFORESTSESSID=([^;]+)/', $header, $m)) {
            $cookie = 'BOREALFORESTSESSID=' . $m[1];
        }
    }
    return ['status'=>$status, 'data'=>json_decode((string)$raw, true)];
}

function report(string $label, array $response, ?callable $valid = null): void
{
    $ok = $response['status'] >= 200 && $response['status'] < 300 && is_array($response['data']) && (int)($response['data']['success'] ?? 0) === 1;
    if ($valid !== null) $ok = $ok && $valid($response['data']);
    echo $label . ':HTTP ' . $response['status'] . ':' . ($ok ? 'PASS' : 'FAIL') . PHP_EOL;
}

$csrfResponse = requestApi('GET', 'api/auth.php?action=csrf');
$csrf = (string)($csrfResponse['data']['csrf_token'] ?? '');
report('csrf', $csrfResponse, static function ($data) { return preg_match('/\A[a-f0-9]{64}\z/i', (string)($data['csrf_token'] ?? '')) === 1; });
$login = requestApi('POST', 'api/auth.php?action=login', ['username'=>$config['qa_username'], 'password'=>$config['qa_password']]);
$csrf = (string)($login['data']['csrf_token'] ?? '');
report('admin-login', $login, static function ($data) { return ($data['user']['role'] ?? '') === 'admin'; });
$me = requestApi('GET', 'api/auth.php?action=me');
report('auth-me', $me, static function ($data) { return ($data['user']['role'] ?? '') === 'admin'; });
$caps = requestApi('GET', 'api/mutation_capabilities.php');
report('mutation-capabilities', $caps);
if (is_array($caps['data']['capabilities'] ?? null)) {
    foreach (['patientsCreate','patientsUpdate','patientArchive','packs','packPayments','invoicePayments','financeLedger','financeLedgerConfirm','rfid','appointments','transfers','marketing'] as $name) {
        echo 'capability-' . $name . ':' . (!empty($caps['data']['capabilities'][$name]) ? 'enabled' : 'disabled') . PHP_EOL;
    }
}

$suffix = bin2hex(random_bytes(5));
$phone = (string)random_int(20000000, 99999999);
$email = 'qa-' . $suffix . '@example.invalid';
$patient = requestApi('POST', 'api/patients.php', ['P_nom'=>'QA Isolé', 'P_prenom'=>'Test', 'P_tel'=>$phone, 'P_email'=>$email, 'P_region'=>'Tunis', 'P_sexe'=>'Autre', 'P_n'=>0, 'P_pt'=>0]);
$patientId = (int)($patient['data']['patient_id'] ?? 0);
report('patient-create', $patient, static function ($data) { return (int)($data['patient_id'] ?? 0) > 0; });
$reread = $patientId ? requestApi('GET', 'api/patients.php?P_id=' . $patientId) : ['status'=>0,'data'=>null];
report('patient-reread', $reread, static function ($data) { return is_array($data['data'] ?? null); });
$update = $patientId ? requestApi('POST', 'api/patients.php', ['P_id'=>$patientId, 'P_nom'=>'QA Isolé Modifié', 'P_notes'=>'Note temporaire de test isolé']) : ['status'=>0,'data'=>null];
report('patient-update', $update);
$updatedRead = $patientId ? requestApi('GET', 'api/patients.php?P_id=' . $patientId) : ['status'=>0,'data'=>null];
report('patient-update-reread', $updatedRead, static function ($data) { return (string)($data['data']['P_nom'] ?? '') === 'QA Isolé Modifié'; });

$pack = $patientId ? requestApi('POST', 'patientRenewPack.php', ['patient_id'=>$patientId, 'sessions'=>3, 'amount'=>'10.000', 'pack_price'=>'50.000', 'pack_name'=>'QA isolated pack', 'started_on'=>date('Y-m-d'), 'request_id'=>'pack-' . $suffix]) : ['status'=>0,'data'=>null];
$packId = (int)($pack['data']['pack_id'] ?? 0);
report('pack-renew-payment', $pack, static function ($data) { return (int)($data['pack_id'] ?? 0) > 0; });
$packRead = $patientId ? requestApi('GET', 'patientPacks.php?patient_id=' . $patientId) : ['status'=>0,'data'=>null];
report('pack-reread', $packRead, static function ($data) { return is_array($data['data'] ?? null) && count($data['data']) > 0; });
$extraPayment = $packId ? requestApi('POST', 'api/pack_payments.php', ['pack_id'=>$packId, 'amount'=>'5.000', 'payment_method'=>'QA', 'request_id'=>'payment-' . $suffix]) : ['status'=>0,'data'=>null];
report('pack-partial-payment', $extraPayment);

$cardUid = 'BFQA-' . strtoupper($suffix);
$associate = $patientId ? requestApi('POST', 'rfidAssociate.php', ['patient_id'=>$patientId, 'card_uid'=>$cardUid]) : ['status'=>0,'data'=>null];
report('rfid-associate', $associate);
$apptStart = date('Y-m-d') . ' 10:00:00';
$apptEnd = date('Y-m-d') . ' 11:00:00';
$appointment = $patientId ? requestApi('POST', 'api/backend_create.php', ['text'=>'QA appointment ' . $suffix, 'start'=>$apptStart, 'end'=>$apptEnd, 'status'=>'Confirmed', 'patient_id'=>$patientId, 'centre'=>'Tunis']) : ['status'=>0,'data'=>null];
$appointmentId = (int)($appointment['data']['id'] ?? 0);
report('appointment-create', $appointment);
$appointmentUpdate = $appointmentId ? requestApi('POST', 'api/backend_update.php', ['id'=>$appointmentId, 'text'=>'QA appointment updated', 'start'=>$apptStart, 'end'=>$apptEnd, 'status'=>'Confirmed', 'patient_id'=>$patientId, 'centre'=>'Tunis']) : ['status'=>0,'data'=>null];
report('appointment-update', $appointmentUpdate);
$appointmentMove = $appointmentId ? requestApi('POST', 'api/backend_move.php', ['id'=>$appointmentId, 'newStart'=>date('Y-m-d') . 'T12:00', 'newEnd'=>date('Y-m-d') . 'T13:00']) : ['status'=>0,'data'=>null];
report('appointment-move', $appointmentMove);
$appointmentCancel = $appointmentId ? requestApi('POST', 'api/backend_delete.php', ['id'=>$appointmentId]) : ['status'=>0,'data'=>null];
report('appointment-cancel', $appointmentCancel);

$sessionAppointment = $patientId ? requestApi('POST', 'api/backend_create.php', ['text'=>'QA RFID session ' . $suffix, 'start'=>date('Y-m-d') . ' 14:00:00', 'end'=>date('Y-m-d') . ' 15:00:00', 'status'=>'Confirmed', 'patient_id'=>$patientId, 'centre'=>'Tunis']) : ['status'=>0,'data'=>null];
report('session-appointment-create', $sessionAppointment);
$validationId = 'rfid-' . $suffix;
$validate = requestApi('POST', 'rfidValidateSession.php', ['card_uid'=>$cardUid, 'request_id'=>$validationId, 'centre'=>'Tunis']);
report('rfid-session-validation', $validate, static function ($data) { return !empty($data['session_counted']); });
$validateDuplicate = requestApi('POST', 'rfidValidateSession.php', ['card_uid'=>$cardUid, 'request_id'=>$validationId, 'centre'=>'Tunis']);
report('rfid-idempotent-replay', $validateDuplicate, static function ($data) { return !empty($data['duplicate']); });
$packAfterSession = $patientId ? requestApi('GET', 'patientPacks.php?patient_id=' . $patientId) : ['status'=>0,'data'=>null];
report('session-pack-reread', $packAfterSession);

$root = new PDO('mysql:host=127.0.0.1;port=3307;dbname=borealforest_historique;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
if ((int)$root->query('SELECT @@port')->fetchColumn() !== 3307) throw new RuntimeException('Wrong QA database port.');
$account = $root->prepare('INSERT INTO bf_bank_accounts (centre,bank_name,account_label,account_last4,currency,active) VALUES (\'Tunis\',\'QA isolated bank\',:label,\'0001\',\'TND\',1)');
$account->execute([':label'=>'QA ' . $suffix]);
$accountId = (int)$root->lastInsertId();
$transfer = requestApi('POST', 'api/transfers.php?action=create', ['centre'=>'Tunis', 'transfer_type'=>'outgoing', 'transfer_date'=>date('Y-m-d'), 'amount'=>'1.000', 'source_account_id'=>$accountId, 'bank_reference'=>'QA-' . $suffix, 'request_id'=>'transfer-' . $suffix]);
$transferId = (int)($transfer['data']['id'] ?? 0);
report('transfer-create', $transfer);
$transferUpdate = $transferId ? requestApi('POST', 'api/transfers.php?action=update', ['id'=>$transferId, 'reason'=>'QA isolated update']) : ['status'=>0,'data'=>null];
report('transfer-update', $transferUpdate);
$transferConfirm = $transferId ? requestApi('POST', 'api/transfers.php?action=confirm', ['id'=>$transferId]) : ['status'=>0,'data'=>null];
report('transfer-confirm', $transferConfirm);
$transferRead = requestApi('GET', 'api/transfers.php?action=detail&id=' . $transferId);
report('transfer-reread-audit', $transferRead, static function ($data) { return ($data['data']['status'] ?? '') === 'confirmed' && count($data['history'] ?? []) >= 3; });

$invoiceRead = requestApi('GET', 'viewFacturePatient.php');
$invoiceRows = $invoiceRead['data']['data'] ?? [];
$invoiceId = 0;
foreach ($invoiceRows as $invoice) if ((float)($invoice['total'] ?? 0) > 0) { $invoiceId = (int)$invoice['id']; break; }
$invoicePayment = $invoiceId ? requestApi('POST', 'api/invoice_payments.php', ['action'=>'record', 'invoice_id'=>$invoiceId, 'amount'=>'0.001', 'payment_method'=>'QA', 'payment_reference'=>'QA-' . $suffix, 'request_id'=>'invpay-' . $suffix]) : ['status'=>0,'data'=>null];
$invoicePaymentId = (int)($invoicePayment['data']['payment_id'] ?? 0);
report('invoice-partial-payment', $invoicePayment, static function ($data) { return (float)($data['amount_paid'] ?? 0) > 0; });
$invoiceSummary = $invoiceId ? requestApi('GET', 'api/invoice_payments.php?invoice_id=' . $invoiceId) : ['status'=>0,'data'=>null];
report('invoice-payment-reread', $invoiceSummary, static function ($data) { return count($data['data'][0]['payments'] ?? []) > 0; });
$invoiceReverse = $invoicePaymentId ? requestApi('POST', 'api/invoice_payments.php', ['action'=>'reverse', 'payment_id'=>$invoicePaymentId, 'request_id'=>'invrev-' . $suffix]) : ['status'=>0,'data'=>null];
report('invoice-payment-correction', $invoiceReverse, static function ($data) { return ($data['status'] ?? '') === 'reversed'; });

$today = date('Y-m-d');
$campaign = requestApi('POST', 'insertMarketingCampaign.php', ['name'=>'QA ' . $suffix, 'platform'=>'QA', 'centre'=>'Tunis', 'budget'=>'1.000', 'start_date'=>$today, 'end_date'=>date('Y-m-d', strtotime('+1 day')), 'notes'=>'Isolated QA', 'request_id'=>'camp-' . $suffix]);
$campaignId = (int)($campaign['data']['id'] ?? 0);
report('marketing-create', $campaign);
$campaignUpdate = $campaignId ? requestApi('POST', 'updateMarketingCampaign.php', ['id'=>$campaignId, 'name'=>'QA updated ' . $suffix, 'platform'=>'QA', 'centre'=>'Tunis', 'budget'=>'2.000', 'start_date'=>$today, 'end_date'=>date('Y-m-d', strtotime('+1 day')), 'request_id'=>'campupd-' . $suffix]) : ['status'=>0,'data'=>null];
report('marketing-update', $campaignUpdate);
$campaignArchive = $campaignId ? requestApi('POST', 'deleteMarketingCampaign.php', ['id'=>$campaignId, 'centre'=>'Tunis', 'request_id'=>'camparch-' . $suffix]) : ['status'=>0,'data'=>null];
report('marketing-archive', $campaignArchive);
$campaignList = requestApi('GET', 'viewMarketingCampaigns.php?centre=Tunis');
$campaignHidden = !in_array($campaignId, array_map(static function ($r) { return (int)$r['id']; }, $campaignList['data']['data'] ?? []), true);
report('marketing-archive-reread', $campaignList, static function ($data) use ($campaignHidden) { return $campaignHidden; });

$archive = $patientId ? requestApi('POST', 'api/patient_archive.php', ['patient_id'=>$patientId, 'action'=>'archive', 'reason'=>'QA isolation only', 'request_id'=>'archive-' . $suffix]) : ['status'=>0,'data'=>null];
report('patient-logical-archive', $archive);
$archivedRead = $patientId ? requestApi('GET', 'api/patients.php?P_id=' . $patientId) : ['status'=>0,'data'=>null];
report('patient-archive-reread', $archivedRead, static function ($data) { return array_key_exists('data', $data) && $data['data'] === null; });
$restore = $patientId ? requestApi('POST', 'api/patient_archive.php', ['patient_id'=>$patientId, 'action'=>'restore', 'reason'=>'QA test cleanup', 'request_id'=>'restore-' . $suffix]) : ['status'=>0,'data'=>null];
report('patient-logical-restore', $restore);

$ledgerList = requestApi('GET', 'api/finance_ledger.php?entry_type=receipt&centre=Tunis');
report('finance-ledger-read', $ledgerList, static function ($data) { return ($data['available'] ?? false) === true; });
$ledgerReceipt = requestApi('POST', 'api/finance_ledger.php', ['action'=>'create','entry_type'=>'receipt','centre'=>'Tunis','amount'=>'2.500','date'=>date('Y-m-d'),'category'=>'QA','payment_method'=>'QA','reference'=>'QA-'.$suffix,'description'=>'QA receipt','request_id'=>'ledger-r-'.$suffix]);
$ledgerReceiptId = (int)($ledgerReceipt['data']['id'] ?? 0);
report('finance-ledger-create-receipt', $ledgerReceipt);
$ledgerReadBack = requestApi('GET', 'api/finance_ledger.php?entry_type=receipt&centre=Tunis');
$ledgerFound = in_array($ledgerReceiptId, array_map(static function ($row) { return (int)$row['id']; }, $ledgerReadBack['data']['data'] ?? []), true);
report('finance-ledger-reread', $ledgerReadBack, static function ($data) use ($ledgerFound) { return $ledgerFound; });
$ledgerConfirm = $ledgerReceiptId ? requestApi('POST', 'api/finance_ledger.php', ['action'=>'confirm','id'=>$ledgerReceiptId,'request_id'=>'ledger-c-'.$suffix]) : ['status'=>0,'data'=>null];
report('finance-ledger-confirm', $ledgerConfirm, static function ($data) { return ($data['status'] ?? '') === 'confirmed'; });
$ledgerExpense = requestApi('POST', 'api/finance_ledger.php', ['action'=>'create','entry_type'=>'expense','centre'=>'Tunis','amount'=>'1.250','date'=>date('Y-m-d'),'category'=>'QA','payment_method'=>'QA','reference'=>'QA-'.$suffix,'description'=>'QA expense','request_id'=>'ledger-e-'.$suffix]);
$ledgerExpenseId = (int)($ledgerExpense['data']['id'] ?? 0);
report('finance-ledger-create-expense', $ledgerExpense);
$ledgerUpdate = $ledgerExpenseId ? requestApi('POST', 'api/finance_ledger.php', ['action'=>'update','id'=>$ledgerExpenseId,'amount'=>'1.500','description'=>'QA expense amended','request_id'=>'ledger-u-'.$suffix]) : ['status'=>0,'data'=>null];
report('finance-ledger-update-pending', $ledgerUpdate);
$ledgerExpenseConfirm = $ledgerExpenseId ? requestApi('POST', 'api/finance_ledger.php', ['action'=>'confirm','id'=>$ledgerExpenseId,'request_id'=>'ledger-ec-'.$suffix]) : ['status'=>0,'data'=>null];
report('finance-ledger-confirm-expense', $ledgerExpenseConfirm);
$ledgerReverse = $ledgerReceiptId ? requestApi('POST', 'api/finance_ledger.php', ['action'=>'reverse','id'=>$ledgerReceiptId,'request_id'=>'ledger-x-'.$suffix]) : ['status'=>0,'data'=>null];
report('finance-ledger-reversal', $ledgerReverse, static function ($data) { return ($data['status'] ?? '') === 'reversed'; });

$dashboard = requestApi('GET', 'adminDashboard.php');
report('dashboard', $dashboard);
$report = requestApi('GET', 'api/reports.php?tab=overview&centre=Tunis');
report('reports-overview', $report, static function ($data) { return ($data['source'] ?? '') === 'borealforest_historique' && isset($data['metrics']['patients_total']['count']); });
$dateFilteredReport = requestApi('GET', 'api/reports.php?tab=overview&from=2026-11-01&to=2026-11-23');
report('reports-date-filter-json-contract', $dateFilteredReport, static function ($data) {
    return ($data['source'] ?? '') === 'borealforest_historique'
        && ($data['period']['from'] ?? null) === '2026-11-01'
        && ($data['period']['to'] ?? null) === '2026-11-23'
        && is_array($data['metrics'] ?? null)
        && isset($data['metrics']['patients_total']['count']);
});
$sqlPatients = (int)$root->query("SELECT COUNT(*) FROM patient WHERE P_region='Tunis'")->fetchColumn();
$reportPatients = (int)($report['data']['metrics']['patients_total']['count'] ?? -1);
echo 'reports-patient-sql-parity:' . ($sqlPatients === $reportPatients ? 'PASS:' : 'FAIL:') . $reportPatients . PHP_EOL;
$sqlHistoricalRevenue = (float)$root->query("SELECT COALESCE(SUM(CAST(recette AS DECIMAL(16,3))),0) FROM recette WHERE region='Tunis'")->fetchColumn();
$reportHistoricalRevenue = (float)($report['data']['metrics']['recettes']['sum'] ?? -1);
echo 'reports-historical-revenue-sql-parity:' . (abs($sqlHistoricalRevenue - $reportHistoricalRevenue) < 0.0005 ? 'PASS' : 'FAIL') . PHP_EOL;
$sqlHistoricalExpense = (float)$root->query("SELECT COALESCE(SUM(CAST(depense AS DECIMAL(16,3))),0) FROM depense WHERE region='Tunis'")->fetchColumn();
$reportHistoricalExpense = (float)($report['data']['metrics']['depenses']['sum'] ?? -1);
echo 'reports-historical-expense-sql-parity:' . (abs($sqlHistoricalExpense - $reportHistoricalExpense) < 0.0005 ? 'PASS' : 'FAIL') . PHP_EOL;
$sqlLedgerReceipt = (float)$root->query("SELECT COALESCE(SUM(amount),0) FROM bf_finance_ledger WHERE centre='Tunis' AND entry_type='receipt' AND status='confirmed'")->fetchColumn();
$reportLedgerReceipt = (float)($report['data']['metrics']['finance_ledger']['receipts_confirmed'] ?? -1);
echo 'reports-ledger-receipt-sql-parity:' . (abs($sqlLedgerReceipt - $reportLedgerReceipt) < 0.0005 ? 'PASS' : 'FAIL') . PHP_EOL;
$sqlLedgerExpense = (float)$root->query("SELECT COALESCE(SUM(amount),0) FROM bf_finance_ledger WHERE centre='Tunis' AND entry_type='expense' AND status='confirmed'")->fetchColumn();
$reportLedgerExpense = (float)($report['data']['metrics']['finance_ledger']['expenses_confirmed'] ?? -1);
echo 'reports-ledger-expense-sql-parity:' . (abs($sqlLedgerExpense - $reportLedgerExpense) < 0.0005 ? 'PASS' : 'FAIL') . PHP_EOL;
echo 'dashboard-finance-ledger:' . (!empty($dashboard['data']['financial_metrics']['finance_ledger']['available']) ? 'PASS' : 'FAIL') . PHP_EOL;

