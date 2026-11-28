import { CommonModule } from '@angular/common';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import { NEVER } from 'rxjs';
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
        { provide: ServiceService, useValue: { baseUrl: 'http://127.0.0.1:8080/borealforest-api/', financeRefresh$: NEVER } },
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
    expect(fixture.nativeElement.querySelector('.overview-chart-grid canvas')).not.toBeNull();

    await new Promise(resolve => setTimeout(resolve, 5));
    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.nativeElement.querySelector('.professional-kpis')?.textContent).toContain('455');
  });

  it('renders eight overview indicators from real metrics and keeps missing pack totals unavailable', () => {
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    request.flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: '2026-11-01', to: '2026-11-28' }, generated_at: new Date().toISOString(),
      metrics: {
        patients_total: { available: true, count: 80, by_centre: [{ centre: 'Tunis', row_count: 50 }, { centre: 'Sfax', row_count: 30 }] },
        patients: { available: true, count: 8, by_centre: [] },
        events: { available: true, count: 25, by_centre: [], status_available: true, by_status: [{ label: 'Pending', total: 5 }, { label: 'Confirmed', total: 8 }, { label: 'Completed', total: 10 }, { label: 'Cancelled', total: 2 }] },
        validated_sessions: { available: true, count: 16, by_centre: [] },
        payment_totals: {
          recettes: { available: true, active_amount: 9000, active_count: 12, confirmed_amount: 8500 },
          depenses: { available: true, active_amount: 4000, active_count: 5, confirmed_amount: 3500 },
          active_balance: 5000
        }
      }, charts: {}
    });
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.kpis.length).toBe(8);
    expect(component.kpis[0].value).toContain('80');
    expect(component.kpis[1].value).toContain('8');
    expect(component.kpis[4].value).toBe('—');
    expect(component.kpis[7].value).toContain('5');
    expect(component.appointmentStatusRows.map(row => row.label)).toEqual(['En attente', 'Confirmé', 'Terminé', 'Annulé']);
    expect(component.reportCenterRows[3].centre).toBe('Total général');
    expect(component.reportCenterRows[3].sessions).toContain('16');
    expect(fixture.nativeElement.querySelector('.ranking-chart .chart-empty-inline')?.textContent).toContain('pathologies');
  });

  it('applies the rolling 7-day range and selected centre to the real reports endpoint', () => {
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php')
      .flush({ success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null }, generated_at: new Date().toISOString(), metrics: {} });
    const component = fixture.componentInstance;
    component.period = 'last7';
    component.centre = 'Sfax';
    component.applyFilters();
    const range = component.dateRange();
    const request = httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php');
    expect(request.request.params.get('centre')).toBe('Sfax');
    expect(request.request.params.get('from')).toBe(range.from);
    expect(request.request.params.get('to')).toBe(range.to);
    const start = new Date(`${range.from}T00:00:00Z`);
    const end = new Date(`${range.to}T00:00:00Z`);
    expect((end.getTime() - start.getTime()) / 86400000).toBe(6);
    request.flush({ success: 1, source: 'users', tab: 'overview', centre: 'Sfax', period: range, generated_at: new Date().toISOString(), metrics: {} });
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
        payment_totals: {
          recettes: { available: true, active_amount: 5000, active_count: 398, confirmed_amount: 4800, pending_amount: 200 },
          depenses: { available: true, active_amount: 2000, active_count: 76, confirmed_amount: 1800, pending_amount: 200 },
          active_balance: 3000, confirmed_balance: 3000
        },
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
    expect(fixture.nativeElement.querySelector('.report-status-strip')?.textContent).toContain('Période analysée');
    const firstKpiCard = fixture.nativeElement.querySelector('.professional-kpis .metric-card');

    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBeFalse();
    expect(fixture.nativeElement.querySelector('.report-state.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.professional-kpis')?.textContent).toMatch(/5.{0,2}000,000 DT/);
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
        payment_totals: {
          recettes: { available: true, active_amount: 5590, active_count: 4, confirmed_amount: 2400, pending_amount: 3190 },
          depenses: { available: true, active_amount: 3735, active_count: 3, confirmed_amount: 1200, pending_amount: 2535 },
          active_balance: 1855, confirmed_balance: 1200
        }
      }
    } as any;

    component.tab = 'billing';
    expect(component.kpis.map(kpi => kpi.label)).toEqual(['Factures', 'Montant facturé', 'Paiements confirmés']);
    expect(component.kpis[0].value).toContain('1');
    expect(component.kpis[1].value).toContain('1');
    expect(component.kpis[2].value).toContain('1');

    component.tab = 'recettes';
    expect(component.kpis.map(kpi => kpi.label)).toEqual(['Total actif', 'Réellement encaissé', 'En attente']);
    expect(component.kpis[0].value).toContain('5');
    expect(component.kpis[1].value).toContain('2');

    component.tab = 'depenses';
    expect(component.kpis.map(kpi => kpi.label)).toEqual(['Total actif', 'Réellement payé', 'En attente']);
    expect(component.kpis[0].value).toContain('3');
    expect(component.kpis[1].value).toContain('1');
  });

  it('uses the V5 unified payment totals and nested effective daily chart contract without double counting', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: '2026-11-01', to: '2026-11-02' },
      generated_at: '2026-11-02T12:00:00+01:00', report_metadata: { timezone: 'Africa/Tunis', period_days: 2, granularity: 'day' },
      metrics: {
        recettes: { available: true, count: 3, sum: 900, by_centre: [] },
        depenses: { available: true, count: 2, sum: 300, by_centre: [] },
        payment_totals: {
          recettes: { available: true, active_count: 3, active_amount: 900, confirmed_count: 2, confirmed_amount: 700, pending_count: 1, pending_amount: 200 },
          depenses: { available: true, active_count: 2, active_amount: 300, confirmed_count: 1, confirmed_amount: 250, pending_count: 1, pending_amount: 50 },
          active_balance: 600, confirmed_balance: 450
        }
      },
      charts: {
        finance_effective_by_day: [
          { period: '2026-11-01', recettes: { active_amount: 400, confirmed_amount: 300 }, depenses: { active_amount: 100, confirmed_amount: 100 } },
          { period: '2026-11-02', recettes: { active_amount: 500, confirmed_amount: 400 }, depenses: { active_amount: 200, confirmed_amount: 150 } }
        ],
        finance_effective_by_centre: [
          { centre: 'Tunis', recettes: { active_amount: 900 }, depenses: { active_amount: 300 } }
        ]
      }
    });
    component.data = {
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: '2026-11-01', to: '2026-11-02' }, generated_at: '2026-11-02T12:00:00+01:00',
      report_metadata: { timezone: 'Africa/Tunis', period_days: 2, granularity: 'day' },
      metrics: {
        recettes: { available: true, count: 3, sum: 900, by_centre: [] },
        payment_totals: { recettes: { available: true, active_count: 3, active_amount: 900, confirmed_amount: 700, pending_amount: 200 }, depenses: { available: true, active_count: 2, active_amount: 300, confirmed_amount: 250, pending_amount: 50 }, active_balance: 600, confirmed_balance: 450 }
      },
      charts: {
        finance_effective_by_day: [
          { period: '2026-11-01', recettes: { active_amount: 400 }, depenses: { active_amount: 100 } },
          { period: '2026-11-02', recettes: { active_amount: 500 }, depenses: { active_amount: 200 } }
        ],
        finance_effective_by_centre: [{ centre: 'Tunis', recettes: { active_amount: 900 }, depenses: { active_amount: 300 } }]
      }
    } as any;
    component.tab = 'recettes';

    expect(component.financeSeries('recettes')).toEqual({ labels: ['2026-11-01', '2026-11-02'], values: [400, 500], source: 'effective-day' });
    expect(component.kpis[0].value).toContain('900');
    expect(component.kpis[1].value).toContain('700');
    expect(component.distributionRows).toEqual([{ label: 'Tunis', value: 900, color: '#10aaa7' }]);
    expect(component.financeChartNote).toBe('');
  });

  it('uses the available monthly series for annual reports and keeps it distinct from KPI totals', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({ success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres', period: { from: null, to: null }, generated_at: new Date().toISOString(), metrics: {} });
    component.data = {
      success: 1, source: 'users', tab: 'depenses', centre: 'Tous les centres', period: { from: '2026-01-01', to: '2026-12-31' }, generated_at: new Date().toISOString(),
      report_metadata: { timezone: 'Africa/Tunis', period_days: 365, granularity: 'month' },
      metrics: { payment_totals: { depenses: { available: true, active_amount: 500, confirmed_amount: 400, pending_amount: 100 } } },
      charts: { finance_by_month: { depense: { available: true, data: [{ period: '2026-01', amount: 400 }, { period: '2026-02', amount: 100 }] } } }
    } as any;
    component.tab = 'depenses';
    expect(component.financeSeries('depenses')).toEqual({ labels: ['2026-01', '2026-02'], values: [400, 100], source: 'month' });
    expect(component.financeChartNote).toContain('agrégats historiques disponibles');
    expect(component.kpis[0].value).toContain('500');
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
        payment_totals: {
          recettes: { available: false, active_amount: null, confirmed_amount: null, pending_amount: null, reason: 'source missing' },
          depenses: { available: true, active_amount: 0, confirmed_amount: 0, pending_amount: 0 }
        }
      }
    } as any;
    component.tab = 'recettes';
    expect(component.kpis[0].value).toBe('—');
    expect(component.kpis[1].value).toBe('—');
    expect(component.kpis[2].value).toBe('—');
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

  it('derives current active and inactive RFID card stock from real totals', () => {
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
        rfid_history: { available: true, count: 56, sum: null, by_centre: [] },
        rfid_history_period: { available: true, count: 14, sum: null, by_centre: [] }
      }
    } as any;
    component.tab = 'rfid';
    expect(component.kpis.map(kpi => kpi.value)).toEqual([
      component.formatNumber(9), component.formatNumber(8), component.formatNumber(1), component.formatNumber(56)
    ]);
    expect(component.kpis[0].label).toContain('enregistrées');
    expect(component.kpis[2].label).toContain('inactives');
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

  it('reads V6.2 chart paths and preserves confirmed zero values as available data', () => {
    const component = fixture.componentInstance;
    httpTesting.expectOne(req => req.url === 'http://127.0.0.1:8080/borealforest-api/api/reports.php').flush({
      success: 1, source: 'users', tab: 'overview', centre: 'Tous les centres',
      period: { from: '2026-11-01', to: '2026-11-28' }, generated_at: new Date().toISOString(),
      metrics: {
        patients_total: { available: true, count: 0, by_centre: [] },
        patients: { available: true, count: 0, by_centre: [] },
        events: { available: true, count: 0, status_available: true, by_status: [{ label: 'Pending', total: 0 }] },
        validated_sessions: { available: true, count: 0, by_centre: [] },
        packs_current: { available: true, count: 0 },
        centre_summary: [{ centre: 'Tunis', patients_total: 0, new_patients: 0, appointments: 0, validated_sessions: 0, packs_current: 0 }],
        payment_totals: {
          recettes: { available: true, active_amount: 0, active_count: 0, confirmed_amount: 0 },
          depenses: { available: true, active_amount: 0, active_count: 0, confirmed_amount: 0 }
        }
      },
      charts: {
        pack_distribution: [{ label: '5 sessions', count: 0 }],
        validated_sessions_by_centre: [{ centre: 'Tunis', sessions: 0 }],
        patient_registrations_by_day: [{ date: '2026-11-28', count: 0 }],
        finance_effective_by_day: [{ date: '2026-11-28', recettes: { active_amount: 0 }, depenses: { active_amount: 0 } }]
      }
    });
    fixture.detectChanges();

    expect(component.activePackMetric().count).toBe(0);
    expect(component.packTypeRows[0].value).toBe(0);
    expect(component.hasPackTypeSeries).toBeTrue();
    expect(component.hasSessionsByCentre).toBeTrue();
    expect(component.hasPatientGrowthSeries).toBeTrue();
    expect(component.hasFinanceSeries).toBeTrue();
    expect(component.financeSeries('recettes').values).toEqual([0]);
    expect(component.distributionRows[0].value).toBe(0);
    expect(component.reportCenterRows[0]).toEqual(jasmine.objectContaining({
      patients: '0', newPatients: '0', appointments: '0', sessions: '0', packs: '0'
    }));
    expect(component.missingApiFields).toEqual([]);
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
