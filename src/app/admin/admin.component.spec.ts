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

  it('derives patient, pack and center indicators from documented current treatment rows', () => {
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
    expect(component.sessionCenterRows?.find(row => row.name === 'Tunis')?.value).toBe(4);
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
    expect(component.totalRecettes).toBe(0);
    expect(component.historicalFinanceLabel('recettes')).toContain('5 590');
    expect(component.historicalFinanceLabel('recettes')).toContain('399');
    expect(component.historicalFinanceLabel('depenses')).toContain('3 735');
    expect(component.historicalFinanceLabel('depenses')).toContain('76');

    component.financialMetrics.historical.available = false;
    expect(component.historicalFinanceLabel('recettes')).toBe('Indisponible');
  });
});
