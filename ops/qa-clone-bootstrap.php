<?php
declare(strict_types=1);

// Test-only bootstrap for the isolated MySQL copy. It refuses port 3306 and
// never emits generated SQL credentials or the test password.
$pdo = new PDO('mysql:host=127.0.0.1;port=3307;dbname=borealforest_historique;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
if ((int)$pdo->query('SELECT @@port')->fetchColumn() !== 3307 || (string)$pdo->query('SELECT DATABASE()')->fetchColumn() !== 'borealforest_historique') {
    throw new RuntimeException('Refusing to configure a non-isolated database target.');
}

$suffix = bin2hex(random_bytes(5));
$authUser = 'bfqa_auth_' . $suffix;
$opsUser = 'bfqa_ops_' . $suffix;
$readUser = 'bfqa_ro_' . $suffix;
$authPassword = bin2hex(random_bytes(24));
$opsPassword = bin2hex(random_bytes(24));
$readPassword = bin2hex(random_bytes(24));
$loginPassword = bin2hex(random_bytes(18));
$qaUsername = 'qa-isolated-' . $suffix;
$db = '`borealforest_historique`';
$quoteIdentifier = static function (string $value): string { return '`' . str_replace('`', '``', $value) . '`'; };
$quoteLiteral = static function (string $value) use ($pdo): string { return $pdo->quote($value); };
$created = [];

try {
    foreach ([[$authUser,$authPassword],[$opsUser,$opsPassword],[$readUser,$readPassword]] as [$user,$password]) {
        $pdo->exec('CREATE USER ' . $quoteIdentifier($user) . "@'localhost' IDENTIFIED BY " . $quoteLiteral($password));
        $created[] = $user;
    }

    $pdo->exec("GRANT SELECT (`id`,`username`,`password_hash`,`role`,`centre_scope`,`active`,`session_version`) ON $db.`bf_api_users` TO " . $quoteIdentifier($authUser) . "@'localhost'");
    $pdo->exec("GRANT UPDATE (`last_login_at`) ON $db.`bf_api_users` TO " . $quoteIdentifier($authUser) . "@'localhost'");
    $pdo->exec("GRANT SELECT,INSERT,UPDATE,DELETE ON $db.`bf_api_login_attempts` TO " . $quoteIdentifier($authUser) . "@'localhost'");
    $pdo->exec("GRANT INSERT ON $db.`bf_api_audit_log` TO " . $quoteIdentifier($authUser) . "@'localhost'");

    $tables = [
        'patient'=>['SELECT','INSERT','UPDATE'], 'bf_patient_archive_events'=>['SELECT','INSERT'],
        'patient_packs'=>['SELECT','INSERT','UPDATE'], 'patient_pack_payments'=>['SELECT','INSERT','UPDATE'],
        'patient_pack_payment_audit'=>['SELECT','INSERT'], 'rfid_cards'=>['SELECT','INSERT','UPDATE'],
        'rfid_history'=>['SELECT','INSERT'], 'events'=>['SELECT','INSERT','UPDATE'],
        'ohb_event_state'=>['SELECT','INSERT','UPDATE'], 'ohb_event_patients'=>['SELECT','INSERT','UPDATE'],
        'ohb_session_validations'=>['SELECT','INSERT','UPDATE'], 'ohb_rfid_requests'=>['SELECT','INSERT'],
        'bf_bank_accounts'=>['SELECT'], 'bf_bank_transfers'=>['SELECT','INSERT','UPDATE'],
        'bf_bank_transfer_audit'=>['SELECT','INSERT'], 'bf_bank_transfer_attachments'=>['SELECT','INSERT'],
        'facture_patient'=>['SELECT'], 'facture_patient_payments'=>['SELECT','INSERT','UPDATE'],
        'facture_patient_payment_audit'=>['SELECT','INSERT'], 'marketing_campaigns'=>['SELECT','INSERT','UPDATE'],
        'bf_marketing_campaign_events'=>['SELECT','INSERT'], 'marketing_reminders'=>['SELECT'],
        'bf_marketing_reminder_events'=>['SELECT','INSERT'], 'bf_api_audit_log'=>['INSERT']
    ];
    foreach ($tables as $table=>$privileges) {
        $exists = $pdo->prepare("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=:table AND table_type='BASE TABLE'");
        $exists->execute([':table'=>$table]);
        if ((int)$exists->fetchColumn() !== 1) continue;
        $pdo->exec('GRANT ' . implode(',', $privileges) . " ON $db." . $quoteIdentifier($table) . ' TO ' . $quoteIdentifier($opsUser) . "@'localhost'");
    }

    $pdo->exec("GRANT SELECT ON $db.* TO " . $quoteIdentifier($readUser) . "@'localhost'");

    $hash = password_hash($loginPassword, PASSWORD_DEFAULT);
    $insert = $pdo->prepare('INSERT INTO bf_api_users (username,password_hash,role,centre_scope,active,session_version) VALUES (:username,:hash,\'admin\',NULL,1,1)');
    $insert->execute([':username'=>$qaUsername, ':hash'=>$hash]);
    $userId = (int)$pdo->lastInsertId();

    $configPath = dirname(__DIR__) . '/.borealforest-local/verification/qa-clone-config.php';
    $config = [
        'auth_user'=>$authUser, 'auth_password'=>$authPassword,
        'ops_user'=>$opsUser, 'ops_password'=>$opsPassword,
        'history_user'=>$readUser, 'history_password'=>$readPassword,
        'qa_username'=>$qaUsername, 'qa_password'=>$loginPassword, 'qa_user_id'=>$userId,
        'sql_users'=>[$authUser,$opsUser,$readUser],
    ];
    if (file_put_contents($configPath, "<?php\nreturn " . var_export($config, true) . ";\n", LOCK_EX) === false) {
        throw new RuntimeException('Unable to write isolated test configuration.');
    }
    $historyPath = dirname(__DIR__) . '/.borealforest-local/verification/qa-clone-history.php';
    if (file_put_contents($historyPath, "<?php\nreturn " . var_export(['username'=>$readUser, 'password'=>$readPassword], true) . ";\n", LOCK_EX) === false) {
        @unlink($configPath);
        throw new RuntimeException('Unable to write isolated read-only configuration.');
    }
    @chmod($configPath, 0600);
    @chmod($historyPath, 0600);
    echo 'Isolated QA principals and test Admin prepared; credentials stored only in ignored local file.' . PHP_EOL;
} catch (Throwable $error) {
    foreach ($created as $user) {
        try { $pdo->exec('DROP USER IF EXISTS ' . $quoteIdentifier($user) . "@'localhost'"); } catch (Throwable $ignored) {}
    }
    @unlink(dirname(__DIR__) . '/.borealforest-local/verification/qa-clone-config.php');
    throw $error;
}
