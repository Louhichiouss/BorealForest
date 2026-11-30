import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AdminComponent } from './admin.component';
import { AppComponent } from '../app.component';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent } from '../testing/admin-layout-stubs';

describe('AdminComponent', () => {
  let component: AdminComponent;
  let fixture: ComponentFixture<AdminComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, HttpClientTestingModule, FormsModule],
      declarations: [ AdminComponent, AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdminComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows optional operational metrics as unavailable when schema data is absent', () => {
    component.moduleMetrics = {
      packs: { available: false, count: null, by_status: [] },
      rfid_cards: { available: true, count: 0, active_count: 0 }
    };

    expect(component.moduleCount('packs')).toBe('Indisponible');
    expect(component.moduleCount('rfid_cards')).toBe('0');
  });

  it('does not replace unavailable dashboard alert data with zero', () => {
    expect(component.alertValue('low-packs')).toBe('Indisponible');
    expect(component.alertValue('expiring-packs')).toBe('Indisponible');
    expect(component.alertValue('follow-up')).toBe('Indisponible');
    expect(component.activePatientsValue).toBe('Indisponible');
    expect(component.activePacksValue).toBe('Indisponible');
  });

  it('derives active patient and pack counts from current treatments, not treatment counters for RFID charts', () => {
    component.dashboardPacksAvailable = true;
    component.dashboardPacks = [{
      pack_id: 14, patient_id: 21, treatment_type: 'pack', centre: 'Tunis', status: 'En cours',
      remaining_sessions: 2, sessions_completed: 4, valid_until: component.todayISO(), next_appointment_at: null
    }];
    component.dashboardLegacyBalances = [];

    expect(component.activePatientsValue).toBe('1');
    expect(component.activePacksValue).toBe('1');
    expect(component.alertValue('low-packs')).toBe('1');
    expect(component.alertValue('expiring-packs')).toBe('1');
    expect(component.alertValue('follow-up')).toBe('1');
    expect(component.sessionCenterRows).toBeNull();

    component.validatedSessionsByCentre = [
      { centre: 'Tunis', count: 0 }, { centre: 'Sfax', count: 2 }, { centre: 'Sousse', count: 1 }
    ];
    expect(component.sessionCenterRows?.find(row => row.name === 'Tunis')?.value).toBe(0);
    expect(component.sessionCenterTotal).toBe(3);
  });

  it('shows only the five priority follow-up cards and routes each to its module', () => {
    const section = fixture.nativeElement.querySelector('.dashboard-alerts') as HTMLElement;
    const cards = Array.from(section.querySelectorAll('a.dashboard-alert')) as HTMLAnchorElement[];
    expect(section.getAttribute('aria-label')).toBe('Suivi prioritaire');
    expect(section.textContent).toContain('Suivi prioritaire');
    expect(cards.length).toBe(5);
    expect(section.textContent).not.toContain('Rendez-vous en retard');
    expect(section.textContent).not.toContain('Factures impayées');
    expect(section.textContent).not.toContain('Patients à relancer');
    expect(section.textContent).not.toContain('Paiements en attente');
    expect(cards.map(card => card.getAttribute('ng-reflect-router-link'))).toEqual(['/packs', '/packs', '/recette', '/depense', '/patient']);
  });

  it('uses the dashboard period and center scoped API metrics in priority follow-up', () => {
    component.dashboardAvailable = true;
    component.dashboardPacksAvailable = true;
    component.dashboardPacks = [];
    component.financialAvailable = true;
    component.financialMetrics = {
      payment_totals: {
        period: { recettes: { active_amount: 1250, confirmed_amount: 1100 }, depenses: { active_amount: 400, confirmed_amount: 350 } },
        by_centre: { Tunis: { recettes: { active_amount: 800, confirmed_amount: 750 }, depenses: { active_amount: 250, confirmed_amount: 200 } } }
      }
    };
    component.newPatientsCount = 3;
    component.selectedCenter = '';
    expect(component.priorityAlertValue('income')).toContain('1');
    expect(component.priorityAlertValue('new-patients')).toBe('3');

    component.selectedCenter = 'Tunis';
    expect(component.priorityAlertValue('income')).toContain('1');
    expect(component.priorityAlertValue('expenses')).toContain('350');
    expect(component.priorityAlertValue('new-patients')).toBe('3');
  });

  it('formats confirmed transfer amount only when its metric is available', () => {
    component.moduleMetrics = { transfers: { available: false, confirmed_amounts: null } };
    expect(component.transferIncomingAmount()).toBe('Indisponible');

    component.moduleMetrics = { transfers: { available: true, confirmed_amounts: { incoming: 0 } } };
    expect(component.transferIncomingAmount()).toBe(component.formatMoney(0));
  });

  it('keeps period appointment totals distinct from lifetime totals', () => {
    component.eventMetrics = { available: true, count: 0, lifetime_available: true, lifetime_count: 3540 };
    expect(component.totalAppointments).toBe(0);
    expect(component.lifetimeAppointmentsLabel).toBe('3 540');

    component.eventMetrics = { available: true, count: 0, lifetime_available: false, lifetime_count: null };
    expect(component.lifetimeAppointmentsLabel).toBe('Indisponible');
    component.eventMetrics = { available: false, count: null };
    expect(component.totalAppointments).toBeNull();
  });

  it('shows historical legacy finance separately from selected-period and ledger amounts', () => {
    component.financialMetrics = {
      period: { recettes: 0, depenses: 0 },
      historical: { available: true, recettes: 5590, depenses: 3735, recette_count: 399, depense_count: 76 },
      finance_ledger: { available: true, period: { receipts_confirmed: 0, expenses_confirmed: 0 } }
    };
    expect(component.totalRecettes).toBeNull();
    expect(component.historicalFinanceLabel('recettes')).toContain('5 590');
    expect(component.historicalFinanceLabel('recettes')).toContain('399');
    expect(component.historicalFinanceLabel('depenses')).toContain('3 735');
    expect(component.historicalFinanceLabel('depenses')).toContain('76');

    component.financialMetrics.historical.available = false;
    expect(component.historicalFinanceLabel('recettes')).toBe('Indisponible');
  });

  it('uses only confirmed financial amounts and preserves real zero values', () => {
    component.financialAvailable = true;
    component.financialMetrics = {
      payment_totals: { period: {
        recettes: { active_amount: 700, confirmed_amount: 0 },
        depenses: { active_amount: 400, confirmed_amount: 0 }
      } }
    };
    expect(component.totalRecettes).toBe(0);
    expect(component.totalDepenses).toBe(0);
    expect(component.netProfit).toBe(0);

    component.financialMetrics.payment_totals.period.recettes.confirmed_amount = null;
    expect(component.totalRecettes).toBeNull();
    expect(component.formatDashboardMoney(component.totalRecettes)).toBe('Indisponible');
  });

  it('uses the backend active-patient totals by centre when available, including true zeroes', () => {
    component.activePatientsMetricAvailable = true;
    component.activePatientsByCentre = { Tunis: 0, Sousse: 4, Sfax: 2 };
    expect(component.activePatientsValue).toBe('6');
    component.selectedCenter = 'Tunis';
    expect(component.activePatientsValue).toBe('0');
    component.activePatientsByCentre = { Tunis: 0 };
    expect(component.activePatientsValue).toBe('0');
    component.selectedCenter = '';
    expect(component.activePatientsValue).toBe('Indisponible');
  });

  it('builds filtered rendezvous and validated-session trends from API responses', () => {
    component.periodEvents = [];
    component.selectedPeriod = 'today';
    expect(component.activityChartAvailable).toBeTrue();
    component.selectedPeriod = 'week';
    component.periodEvents = [{ start: `${component.todayISO()}T10:00:00` }];
    expect(component.activityChartAvailable).toBeTrue();
    expect(component.activityBuckets.reduce((total, bucket) => total + bucket.value, 0)).toBe(1);

    component.activityMetric = 'sessions';
    component.validatedSessionsByDay = [{ date: component.todayISO(), count: 2 }];
    expect(component.activityChartAvailable).toBeTrue();
    expect(component.activityBuckets.reduce((total, bucket) => total + bucket.value, 0)).toBe(2);
  });
});
