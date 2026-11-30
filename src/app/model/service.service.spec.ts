import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

import { ServiceService } from './service.service';

describe('ServiceService', () => {
  let service: ServiceService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(ServiceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('routes legacy contact and request reads through authenticated APIs with session credentials', () => {
    service.getUsers().subscribe();
    const users = http.expectOne(service.baseUrl + 'api/contacts.php');
    expect(users.request.method).toBe('GET');
    expect(users.request.withCredentials).toBeTrue();
    users.flush({ success: 1, data: [] });

    service.getpinterface().subscribe();
    const compatibility = http.expectOne(service.baseUrl + 'api/pinterface_requests.php');
    expect(compatibility.request.method).toBe('GET');
    expect(compatibility.request.withCredentials).toBeTrue();
    compatibility.flush({ success: 1, data: [] });

    http.expectNone(service.baseUrl + 'view.php');
  });

  it('requests appointment windows with GET query parameters for the read-only allowlist', () => {
    const start = { toString: () => '2026-11-01T00:00:00' } as any;
    const end = { toString: () => '2026-12-01T00:00:00' } as any;
    service.getEvents(start, end).subscribe();

    const request = http.expectOne(req => req.url === service.baseUrl + 'api/backend_events.php');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('start')).toBe('2026-11-01T00:00:00');
    expect(request.request.params.get('end')).toBe('2026-12-01T00:00:00');
    expect(request.request.withCredentials).toBeTrue();
    request.flush([]);
  });

  it('loads the complete historical appointment list from the protected endpoint', () => {
    service.getdate().subscribe();
    const request = http.expectOne(req => req.url === service.baseUrl + 'api/backend_events.php');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.has('start')).toBeFalse();
    expect(request.request.params.has('end')).toBeFalse();
    expect(request.request.withCredentials).toBeTrue();
    request.flush([{ id: 9, text: 'Synthetic appointment', start: '2026-11-23 09:00:00', end: '2026-11-23 10:00:00', barColor: '#3c78d8' }]);
  });

  it('binds each RFID validation mutation to the explicitly selected appointment', () => {
    service.rfidValidateSession('CARD-01', 'rfid-request-0001', 8462).subscribe();
    const request = http.expectOne(service.baseUrl + 'api/rfid_validate_session_modern.php');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-CSRF-Token')).not.toBeNull();
    expect(request.request.headers.get('X-Request-ID')).toBe('rfid-request-0001');
    expect(request.request.body).toEqual({ card_uid: 'CARD-01', request_id: 'rfid-request-0001', event_id: 8462, centre: '' });
    request.flush({ success: 1, event_id: 8462, duplicate: false });
  });

  it('loads the selected patient’s current RFID card through a credentialed read', () => {
    service.getRfidCardOptions(555).subscribe();
    const request = http.expectOne(req => req.url === service.baseUrl + 'api/rfid_card_options.php'
      && req.params.get('patient_id') === '555');
    expect(request.request.method).toBe('GET');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ success: 1, current_card: { card_uid: 'CARD-01', active: true } });
  });

  it('loads patient prescriptions, doctors and files with authenticated cookies', () => {
    service.getPatientMedicalRecord(44).subscribe();
    const request = http.expectOne(req => req.url === service.baseUrl + 'api/patient_prescriptions.php'
      && req.params.get('patient_id') === '44');
    expect(request.request.method).toBe('GET');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ success: 1, prescriptions: [], doctors: [] });
  });

  it('uses the VPS download contract and includes cookies for prescription files', () => {
    service.downloadPatientPrescription(82).subscribe();
    const request = http.expectOne(req => req.url === service.baseUrl + 'api/patient_prescriptions.php'
      && req.params.get('action') === 'download' && req.params.get('file_id') === '82');
    expect(request.request.method).toBe('GET');
    expect(request.request.withCredentials).toBeTrue();
    request.flush(new Blob(['file']));
  });

  it('sends prescription actions and multipart uploads with CSRF and cookies', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.updatePatientPrescriptions('archive_file', { patient_id: 44, prescription_id: 6, file_id: 82 }).subscribe();
    const archive = http.expectOne(service.baseUrl + 'api/patient_prescriptions.php');
    expect(archive.request.withCredentials).toBeTrue();
    expect(archive.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(archive.request.body).toEqual({ patient_id: 44, prescription_id: 6, file_id: 82, action: 'archive_file' });
    archive.flush({ success: 1 });

    service.uploadPatientPrescription(44, new File(['pdf'], 'ordonnance.pdf', { type: 'application/pdf' }), 6).subscribe();
    const upload = http.expectOne(service.baseUrl + 'api/patient_prescriptions.php');
    expect(upload.request.method).toBe('POST');
    expect(upload.request.withCredentials).toBeTrue();
    expect(upload.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(upload.request.body.get('action')).toBe('upload');
    expect(upload.request.body.get('patient_id')).toBe('44');
    expect(upload.request.body.get('prescription_id')).toBe('6');
    expect(upload.request.body.get('file')).toBeTruthy();
    upload.flush({ success: 1 });
  });

  it('sends campaign mutations only to the guarded API with CSRF and an idempotency key', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.addMarketingCampaign({ name: 'Campaign', centre: 'Tunis' }).subscribe();

    const request = http.expectOne(service.baseUrl + 'api/marketing_campaign_mutation.php');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.body.action).toBe('create');
    expect(request.request.body.request_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(request.request.headers.get('X-Request-ID')).toBe(request.request.body.request_id);
    request.flush({ success: 1, id: 21 });
  });

  it('loads marketing reminders only from the authenticated API route', () => {
    service.getMarketingReminders().subscribe();

    const request = http.expectOne(service.baseUrl + 'api/marketing_reminders.php');
    expect(request.request.method).toBe('GET');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ success: 1, data: [] });
    http.expectNone(service.baseUrl + 'viewMarketingReminders.php');
  });

  it('sends reminder payment confirmation with CSRF and an idempotency key', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.payMarketingReminder(3).subscribe();

    const request = http.expectOne(service.baseUrl + 'api/marketing_reminders.php');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.body.action).toBe('confirm_payment');
    expect(request.request.body.id).toBe(3);
    expect(request.request.body.request_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(request.request.headers.get('X-Request-ID')).toBe(request.request.body.request_id);
    request.flush({ success: 1, id: 3, next_payment: '2026-12-23' });
  });

  it('archives Marketing activities with the action accepted by the VPS', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.deleteMarketingEvent(17).subscribe();

    const request = http.expectOne(service.baseUrl + 'api/marketing_events.php');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.body.action).toBe('archive');
    expect(request.request.body.id).toBe(17);
    expect(request.request.body.request_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    request.flush({ success: 1, id: 17, action: 'archive' });
  });

  it('routes confirmed transfer corrections through the audited endpoint with CSRF and versioning', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.correctTransfer({ id: 4, expected_version: 2, request_id: 'transfer-correction-4-v2', amount: '120.000' }).subscribe();

    const request = http.expectOne(service.baseUrl + 'api/transfers.php?action=correct');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.body.id).toBe(4);
    expect(request.request.body.expected_version).toBe(2);
    expect(request.request.body.request_id).toBe('transfer-correction-4-v2');
    request.flush({ success: 1, id: 4, status: 'confirmed', correction_version: 3 });
  });

  it('routes invoice mutations through the protected invoice API with CSRF', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.addFacturePatient({ patient_id: 7, centre: 'Tunis' }).subscribe();

    const request = http.expectOne(service.baseUrl + 'api/invoices.php');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.body.action).toBe('create');
    expect(request.request.headers.get('X-Request-ID')).toBe(request.request.body.request_id);
    request.flush({ success: 1, id: 5 });
  });

  it('routes scoped clinical and finance writes through guarded APIs with CSRF and stable request IDs', () => {
    (service as any).csrfToken = 'test-csrf-token';
    service.createPatient({ P_nom: 'Synthetic', P_prenom: 'Sandbox' }).subscribe();
    const patient = http.expectOne(service.baseUrl + 'api/patients.php');
    expect(patient.request.method).toBe('POST');
    expect(patient.request.withCredentials).toBeTrue();
    expect(patient.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    patient.flush({ success: 1, id: 900001 });

    service.createFinanceLedgerEntry({ entry_type: 'receipt', centre: 'Tunis', amount: '10.000', date: '2026-11-24' }).subscribe();
    const finance = http.expectOne(service.baseUrl + 'api/finance_ledger.php');
    expect(finance.request.method).toBe('POST');
    expect(finance.request.withCredentials).toBeTrue();
    expect(finance.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(finance.request.body.action).toBe('create');
    expect(finance.request.body.request_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(finance.request.headers.get('X-Request-ID')).toBe(finance.request.body.request_id);
    finance.flush({ success: 1, id: 900002, status: 'pending' });

    http.expectNone(service.baseUrl + 'insert5.php');
    http.expectNone(service.baseUrl + 'insertRecette.php');
  });

  it('sends password-only admin login with CSRF and publishes auth only after `me` confirms admin', () => {
    const mockPassword = 'unit-test-only-value';
    let result: any;
    service.loginAdminWithPassword(mockPassword).subscribe(value => result = value);

    const csrf = http.expectOne(service.baseUrl + 'api/auth.php?action=csrf');
    expect(csrf.request.method).toBe('GET');
    expect(csrf.request.withCredentials).toBeTrue();
    csrf.flush({ success: 1, csrf_token: 'a'.repeat(64) });

    const login = http.expectOne(service.baseUrl + 'api/auth.php?action=admin_login');
    expect(login.request.method).toBe('POST');
    expect(login.request.withCredentials).toBeTrue();
    expect(login.request.body).toEqual({ password: mockPassword });
    expect(login.request.headers.get('X-CSRF-Token')).toBe('a'.repeat(64));
    login.flush({
      success: 1,
      user: { id: 11, username: 'systeme gestion ohb', role: 'admin', centre_scope: null },
      csrf_token: 'b'.repeat(64)
    });

    expect(result).toBeUndefined();
    const me = http.expectOne(service.baseUrl + 'api/auth.php?action=me');
    expect(me.request.method).toBe('GET');
    expect(me.request.withCredentials).toBeTrue();
    me.flush({
      success: 1,
      user: { id: 11, username: 'systeme gestion ohb', role: 'admin', centre_scope: null },
      csrf_token: 'c'.repeat(64)
    });

    expect(result?.success).toBe(1);
    expect(result?.user?.role).toBe('admin');
    expect(service.apiUser?.username).toBe('systeme gestion ohb');
  });

  it('does not publish an admin session when the post-login `me` check is refused', () => {
    let error: any;
    service.loginAdminWithPassword('unit-test-only-value').subscribe({ error: value => error = value });
    http.expectOne(service.baseUrl + 'api/auth.php?action=csrf').flush({ success: 1, csrf_token: 'a'.repeat(64) });
    http.expectOne(service.baseUrl + 'api/auth.php?action=admin_login').flush({
      success: 1,
      user: { id: 11, username: 'systeme gestion ohb', role: 'admin', centre_scope: null }
    });
    http.expectOne(service.baseUrl + 'api/auth.php?action=me').flush(
      { success: 0, message: 'Authentication required' },
      { status: 401, statusText: 'Unauthorized' }
    );
    expect(error?.status).toBe(401);
    expect(service.apiUser).toBeNull();
  });

  it('rejects an HTTP 200 login response that does not confirm success', () => {
    let error: any;
    service.loginAdminWithPassword('unit-test-only-value').subscribe({ error: value => error = value });
    http.expectOne(service.baseUrl + 'api/auth.php?action=csrf').flush({ success: 1, csrf_token: 'a'.repeat(64) });
    http.expectOne(service.baseUrl + 'api/auth.php?action=admin_login').flush({ success: 0, message: 'Invalid credentials' });
    expect(error?.message).toBe('ADMIN_LOGIN_NOT_CONFIRMED');
    http.expectNone(service.baseUrl + 'api/auth.php?action=me');
    expect(service.apiUser).toBeNull();
  });
});
