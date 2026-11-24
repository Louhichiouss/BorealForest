import { CommonModule } from '@angular/common';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { ServiceService } from '../model/service.service';
import { RapportsComponent } from './rapports.component';

describe('RapportsComponent', () => {
  let fixture: ComponentFixture<RapportsComponent>;
  let httpTesting: HttpTestingController;
  const authUser = { id: 11, username: 'test-admin', role: 'admin', centre_scope: null };
  const authSubject = new BehaviorSubject<any>(authUser);
  const centreSubject = new BehaviorSubject<string>('');

  beforeEach(async () => {
    authSubject.next(authUser);
    centreSubject.next('');
    await TestBed.configureTestingModule({
      declarations: [RapportsComponent],
      imports: [CommonModule, FormsModule, HttpClientTestingModule],
      providers: [
        { provide: ServiceService, useValue: { baseUrl: 'http://127.0.0.1:8080/borealforest-api/' } },
        { provide: AuthSessionStateService, useValue: { user$: authSubject.asObservable() } },
        { provide: AdminCenterContextService, useValue: { selectedCentre$: centreSubject.asObservable() } }
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RapportsComponent);
    fixture.detectChanges();
  });

  afterEach(() => httpTesting.verify());

  it('renders KPI data on HTTP 200 without waiting for Chart.js', async () => {
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    expect(request.request.method).toBe('GET');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.params.get('tab')).toBe('overview');
    expect(request.request.params.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(request.request.params.get('to')).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    request.flush({
      success: 1,
      source: 'borealforest_historique',
      tab: 'overview',
      centre: 'Tous les centres',
      period: { from: request.request.params.get('from'), to: request.request.params.get('to') },
      generated_at: new Date().toISOString(),
      metrics: {
        patients: { available: true, count: 12, sum: null, by_centre: [] },
        patients_total: { available: true, count: 455, sum: null, by_centre: [{ centre: 'Tunis', row_count: 455, amount: null }] },
        events: { available: true, count: 3539, sum: null, by_centre: [] },
        factures: { available: true, count: 5, sum: 250, by_centre: [], by_status: [] },
        recettes: { available: true, count: 398, sum: 5000, by_centre: [] },
        depenses: { available: true, count: 76, sum: 2000, by_centre: [] }
      },
      charts: { sessions_by_month: { available: false, data: [] }, finance_by_month: {} },
      notice: 'Aggregated test response'
    });

    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.componentInstance.data?.success).toBe(1);
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.professional-kpis')?.textContent).toContain('455');
    expect(fixture.nativeElement.querySelector('canvas[aria-label="Graphique principal du rapport"]')).not.toBeNull();

    await new Promise(resolve => setTimeout(resolve, 5));
    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.nativeElement.querySelector('.professional-kpis')?.textContent).toContain('455');
  });

  it('renders a real-shaped successful report response without remaining frozen in loading', async () => {
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    const payload = {
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: '2026-11-01', to: '2026-11-24' }, generated_at: '2026-11-24T10:15:00+01:00',
      metrics: {
        patients: { available: true, count: 14, sum: null, by_centre: [{ centre: 'Tunis', row_count: 14, amount: null }] },
        patients_total: { available: true, count: 455, sum: null, by_centre: [{ centre: 'Tunis', row_count: 300, amount: null }, { centre: 'Sousse', row_count: 155, amount: null }] },
        events: { available: true, count: 3539, sum: null, by_centre: [], centre_attribution_available: true },
        factures: { available: true, count: 5, sum: 250, by_centre: [{ centre: 'Tunis', row_count: 5, amount: 250 }], by_status: [{ label: 'payée', total: 5 }] },
        recettes: { available: true, count: 398, sum: 5000, by_centre: [{ centre: 'Tunis', row_count: 398, amount: 5000 }] },
        depenses: { available: true, count: 76, sum: 2000, by_centre: [{ centre: 'Tunis', row_count: 76, amount: 2000 }] },
        finance_ledger: { available: true, receipts_confirmed: 250, expenses_confirmed: 80, pending_count: 2, reversed_count: 0, by_centre: [] },
        validated_sessions: { available: false, count: null, sum: null, by_centre: [], reason: 'Registre indisponible.' }
      },
      charts: {
        sessions_by_month: { available: true, validated_available: false, data: [{ period: '2026-11', appointments: 3539 }] },
        validated_sessions_by_month: { available: false, data: [] },
        finance_by_month: {
          recette: { available: true, data: [{ period: '2026-11', amount: 5000 }] },
          depense: { available: true, data: [{ period: '2026-11', amount: 2000 }] }
        }
      },
      notice: null
    };
    request.flush(JSON.stringify(payload), { status: 200, statusText: 'OK' });

    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.professional-kpis')?.textContent).toContain('455');
    expect(fixture.nativeElement.querySelector('.recent-reports')?.textContent).toContain('Rapport détaillé');
    const firstKpiCard = fixture.nativeElement.querySelector('.professional-kpis .metric-card');

    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.professional-kpis')?.textContent).toContain('5 000,000 DT');
    expect(fixture.nativeElement.querySelector('.professional-kpis .metric-card')).toBe(firstKpiCard);
  });

  it('stops loading and shows a retryable error for an empty HTTP 200 body', () => {
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    expect(request.request.responseType).toBe('text');
    request.flush('', { status: 200, statusText: 'OK' });
    fixture.detectChanges();

    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.componentInstance.data).toBeNull();
    expect(fixture.componentInstance.error).toContain('sans contenu JSON');
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.retry-button')).not.toBeNull();
  });

  it('stops loading and reports invalid JSON for a malformed HTTP 200 body', () => {
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    request.flush('{"success":1,"metrics":', { status: 200, statusText: 'OK' });
    fixture.detectChanges();

    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.componentInstance.data).toBeNull();
    expect(fixture.componentInstance.error).toContain('pas un JSON valide');
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.retry-button')).not.toBeNull();
  });

  it('cancels a superseded request and applies only the newest report response', () => {
    fixture.componentInstance.load('duplicate request regression');
    const requests = httpTesting.match(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    const active = requests.filter(request => !request.cancelled);
    expect(active.length).toBe(1);
    expect(requests.some(request => request.cancelled)).toBeTrue();

    active[0].flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: null, to: null }, generated_at: new Date().toISOString(),
      metrics: { patients_total: { available: true, count: 455, sum: null, by_centre: [] } },
      charts: {}
    });
    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.componentInstance.data?.metrics['patients_total'].count).toBe(455);
  });

  it('makes one request for a changed tab and no request when reselecting the active tab', () => {
    const initial = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    initial.flush({ success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null }, generated_at: new Date().toISOString(), metrics: {} });
    fixture.componentInstance.selectTab('overview');
    expect(httpTesting.match(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').length).toBe(0);

    fixture.componentInstance.selectTab('billing');
    const changedTab = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    expect(changedTab.request.params.get('tab')).toBe('billing');
    expect(httpTesting.match(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').length).toBe(0);
    changedTab.flush({ success: 1, source: 'users', tab: 'billing', centre: 'Tous les centres', period: { from: null, to: null }, generated_at: new Date().toISOString(), metrics: {} });
  });

  it('maps billing, revenue and expense tabs only to their own response metrics', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null },
      generated_at: new Date().toISOString(), metrics: {}
    });
    component.data = {
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: null, to: null }, generated_at: new Date().toISOString(),
      metrics: {
        patients: { available: true, count: 455, sum: null, by_centre: [] },
        patients_total: { available: true, count: 455, sum: null, by_centre: [] },
        factures: { available: true, count: 1, sum: 1280, by_centre: [], by_status: [] },
        invoice_payments: { available: true, count: 1, sum: 1280, by_centre: [] },
        recettes: { available: true, count: 4, sum: 5590, by_centre: [] },
        depenses: { available: true, count: 3, sum: 3735, by_centre: [] },
        finance_ledger: { available: true, receipts_confirmed: 2400, expenses_confirmed: 1200, pending_count: 0, reversed_count: 0, by_centre: [] }
      }
    } as any;

    component.tab = 'billing';
    expect(component.kpis.map(kpi => kpi.label)).toEqual(['Factures', 'Paiements confirmés']);
    expect(component.kpis[0].value).toContain('1');
    expect(component.kpis[1].value).toContain('1');

    component.tab = 'recettes';
    expect(component.kpis.map(kpi => kpi.label)).toEqual(['Recettes historiques', 'Recettes confirmées']);
    expect(component.kpis[0].value).toContain('5');
    expect(component.kpis[1].value).toContain('2');

    component.tab = 'depenses';
    expect(component.kpis.map(kpi => kpi.label)).toEqual(['Dépenses historiques', 'Dépenses confirmées']);
    expect(component.kpis[0].value).toContain('3');
    expect(component.kpis[1].value).toContain('1');
  });

  it('keeps unavailable distinct from a real zero on tab KPIs', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null },
      generated_at: new Date().toISOString(), metrics: {}
    });
    component.data = {
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: null, to: null }, generated_at: new Date().toISOString(),
      metrics: {
        recettes: { available: false, count: null, sum: null, by_centre: [], reason: 'source missing' },
        finance_ledger: { available: true, receipts_confirmed: 0, expenses_confirmed: 0, pending_count: 0, reversed_count: 0 }
      }
    } as any;
    component.tab = 'recettes';
    expect(component.kpis[0].value).toBe('Indisponible');
    expect(component.kpis[1].value).toContain('0');
  });

  it('does not report a patient breakdown on a financial tab when the finance source is empty', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null },
      generated_at: new Date().toISOString(), metrics: {}
    });
    component.data = {
      success: 1, source: 'users', tab: 'recettes', centre: 'Tous les centres',
      period: { from: null, to: null }, generated_at: new Date().toISOString(),
      metrics: {
        patients_total: { available: true, count: 455, sum: null, by_centre: [{ centre: 'Tunis', row_count: 455, amount: null }] },
        recettes: { available: true, count: 0, sum: 0, by_centre: [] }
      }
    } as any;
    component.tab = 'recettes';
    expect(component.hasActiveBreakdown).toBeFalse();
  });

  it('shows all-time RFID stock separately from period assignments', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null },
      generated_at: new Date().toISOString(), metrics: {}
    });
    component.data = {
      success: 1, source: 'users', tab: 'rfid', centre: 'Tous les centres',
      period: { from: '2026-11-01', to: '2026-11-24' }, generated_at: new Date().toISOString(),
      metrics: {
        rfid_cards: { available: true, count: 9, active_count: 8, sum: null, by_centre: [] },
        rfid_cards_period: { available: true, count: 5, sum: null, by_centre: [] },
        rfid_history: { available: true, count: 56, sum: null, by_centre: [] },
        rfid_history_period: { available: true, count: 14, sum: null, by_centre: [] }
      }
    } as any;
    component.tab = 'rfid';
    expect(component.kpis.map(kpi => kpi.value)).toEqual([
      component.formatNumber(9), component.formatNumber(8), component.formatNumber(5), component.formatNumber(56), component.formatNumber(14)
    ]);
    expect(component.kpis[0].label).toContain('enregistrées');
    expect(component.kpis[2].label).toContain('période');
  });

  it('shows appointment status counts only when the API confirms status availability', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null },
      generated_at: new Date().toISOString(), metrics: {}
    });
    expect(component.appointmentStatusNote({ available: true, count: 4, sum: null, by_centre: [], status_available: true, by_status: [{ label: 'Completed', total: 2 }, { label: 'Confirmed', total: 2 }] })).toBe('Completed: 2 · Confirmed: 2');
    expect(component.appointmentStatusNote({ available: true, count: 4, sum: null, by_centre: [], status_available: false })).toBe('Statuts indisponibles pour ce périmètre');
  });

  it('rejects oversized report responses before JSON parsing or chart rendering', () => {
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    const oversizedBody = JSON.stringify({ success: 1, source: 'users', metrics: {} }) + ' '.repeat(512 * 1024);
    request.flush(oversizedBody, { status: 200, statusText: 'OK' });
    fixture.detectChanges();

    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.componentInstance.data).toBeNull();
    expect(fixture.componentInstance.error).toContain('dépasse la taille maximale');
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.retry-button')).not.toBeNull();
  });
});
