import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';

import { PatientComponent } from './patient.component';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { of, throwError } from 'rxjs';

describe('PatientComponent', () => {
  let component: PatientComponent;
  let fixture: ComponentFixture<PatientComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ PatientComponent ],
      imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterTestingModule],
      providers: [
        { provide: AppComponent, useValue: { hideHeaderAndFooter: false } },
        { provide: ServiceService, useValue: {} }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PatientComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('prefills legacy reconciliation from dossier counters without adding sessions', () => {
    component.isEditMode = true;
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.packPaymentMutationsEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.selectedPatient = { P_id: 42, P_n: 12, P_nbs: 5, P_pt: 300, pack_id: null } as any;
    component.patientForm.patchValue({ pack_id: null, P_n: 12, P_nbs: 5 });

    expect(component.canReconcileLegacyBalance).toBeTrue();
    component.selectLegacyReconciliation();

    expect(component.legacyReconciliationMode).toBeTrue();
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(12);
    expect(component.patientForm.get('treatment_done')?.value).toBe(5);
    expect(component.treatmentRemaining).toBe(7);
    expect(component.patientForm.get('treatment_price')?.value).toBe('');
    expect(component.patientForm.get('treatment_amount_paid')?.value).toBe('');
  });

  it('sends a new-pack operation from patient edit and reuses its idempotency key after a lost response', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.packPaymentMutationsEnabled = true;
    const service = (component as any).service;
    service.getPatientPacks = jasmine.createSpy('getPatientPacks').and.returnValue(of({ success: 1, data: [], legacy_balances: [] }));
    service.getPatientMedicalRecord = jasmine.createSpy('getPatientMedicalRecord').and.returnValue(of({ success: 1, data: { doctors: [], prescriptions: [] } }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    const update = service.updatePatient = jasmine.createSpy('updatePatient')
      .and.returnValues(throwError(() => ({ status: 0 })), of({ success: 1 }));
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_patientId: number, done: () => void) => done());
    spyOn(component, 'loadPatients');

    component.openEditModal({
      P_id: 42, P_nom: 'Patient', P_prenom: 'Test', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre',
      P_n: 18, P_nbs: 14, P_pt: 2000, pack_id: null
    });
    component.selectTreatmentType('pack');
    component.patientForm.patchValue({
      treatment_name: 'OHB 5', treatment_sessions: 5, treatment_done: 1,
      treatment_price: '460', treatment_amount_paid: '460', treatment_started_on: '2026-12-01', treatment_valid_until: ''
    });

    component.savePatient();
    component.savePatient();

    const first = update.calls.argsFor(0)[0] as any;
    const retry = update.calls.argsFor(1)[0] as any;
    expect(first.treatment_operation).toEqual(jasmine.objectContaining({
      action: 'assign_new_pack', sessions_total: 5, sessions_completed: 1, pack_price: 460, amount_paid: 460,
      expected_P_n: 18, expected_P_nbs: 14, expected_P_pt: 2000
    }));
    expect(component.treatmentRemaining).toBe(4);
    expect(retry.treatment_operation.request_id).toBe(first.treatment_operation.request_id);
  });

  it('sends historical reconciliation with existing counters and confirmed paid amount, without a new payment operation', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.packPaymentMutationsEnabled = true;
    const service = (component as any).service;
    service.getPatientPacks = jasmine.createSpy('getPatientPacks').and.returnValue(of({ success: 1, data: [], legacy_balances: [] }));
    service.getPatientMedicalRecord = jasmine.createSpy('getPatientMedicalRecord').and.returnValue(of({ success: 1, data: { doctors: [], prescriptions: [] } }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1 }));
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_patientId: number, done: () => void) => done());
    spyOn(component, 'loadPatients');

    component.openEditModal({
      P_id: 43, P_nom: 'Patient', P_prenom: 'Historique', P_tel: '20123457', P_region: 'Sfax', P_sexe: 'Autre',
      P_n: 12, P_nbs: 5, P_pt: 300, pack_id: null
    });
    component.selectLegacyReconciliation();
    component.patientForm.patchValue({ treatment_amount_paid: '200', historical_paid_confirmed: true });

    component.savePatient();

    const operation = (update.calls.mostRecent().args[0] as any).treatment_operation;
    expect(operation).toEqual(jasmine.objectContaining({
      action: 'reconcile_legacy', sessions_total: 12, sessions_completed: 5,
      amount_paid: 200, historical_paid_confirmed: true, expected_P_n: 12,
      expected_P_nbs: 5, expected_P_pt: 300
    }));
    expect((update.calls.mostRecent().args[0] as any).P_n).toBeUndefined();
    expect((update.calls.mostRecent().args[0] as any).P_nbs).toBeUndefined();
  });

  it('shows the selected treatment fields even when write capabilities are unavailable', () => {
    component.showFormModal = true;
    component.patientCreateEnabled = false;
    component.apiAuthenticated = true;
    component.apiRole = 'medical';
    fixture.detectChanges();

    const choose = (mode: 'none' | 'single' | 'pack') => {
      const option: HTMLButtonElement | null = Array.from(fixture.nativeElement.querySelectorAll('.treatment-choice button'))
        .find((candidate: any) => candidate.textContent.trim().toLocaleLowerCase('fr').includes(mode === 'none' ? 'sans traitement' : mode === 'single' ? 'unit' : 'pack')) as HTMLButtonElement | undefined || null;
      expect(option).withContext(`option ${mode} should be rendered`).not.toBeNull();
      expect(option!.disabled).withContext(`option ${mode} should stay interactive`).toBeFalse();
      option!.click();
      fixture.detectChanges();
      expect(option!.classList.contains('selected')).toBeTrue();
      expect(option!.getAttribute('aria-pressed')).toBe('true');
    };

    choose('single');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('single');
    expect(fixture.nativeElement.textContent).toContain('Nombre de séances');
    expect(fixture.nativeElement.textContent).toContain('Séances effectuées');
    expect(fixture.nativeElement.textContent).toContain('Séances restantes');
    expect(fixture.nativeElement.textContent).toContain('Prix unitaire');
    expect(fixture.nativeElement.textContent).toContain('Prix total calculé');
    expect(fixture.nativeElement.textContent).toContain('Montant payé');
    expect(fixture.nativeElement.textContent).toContain('Reste à payer');
    expect(fixture.nativeElement.textContent).toContain('Date de début');
    expect(fixture.nativeElement.textContent).toContain('Première séance prévue');
    expect(fixture.nativeElement.textContent).toContain('Date de fin');
    expect(fixture.nativeElement.textContent).toContain('Carte RFID (facultative)');

    component.patientForm.patchValue({ treatment_sessions: 12, treatment_done: 3, treatment_price: '10', treatment_amount_paid: '50' });
    fixture.detectChanges();
    expect(component.treatmentRemaining).toBe(9);
    expect(component.treatmentPriceTotal).toBe(120);

    choose('pack');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('pack');
    expect(fixture.nativeElement.textContent).toContain('Nom du pack');
    expect(fixture.nativeElement.textContent).toContain('Nombre de séances');
    expect(fixture.nativeElement.textContent).toContain('Séances effectuées');
    expect(fixture.nativeElement.textContent).toContain('Séances restantes');
    expect(fixture.nativeElement.textContent).toContain('Prix global du pack');
    expect(fixture.nativeElement.textContent).toContain('Montant payé');
    expect(fixture.nativeElement.textContent).toContain('Reste à payer');
    expect(fixture.nativeElement.textContent).toContain('Date de début');
    expect(fixture.nativeElement.textContent).toContain('Première séance prévue');
    expect(fixture.nativeElement.textContent).toContain('Date de fin');
    expect(fixture.nativeElement.textContent).toContain('Carte RFID (facultative)');
    expect(fixture.nativeElement.querySelector('.patient-form-footer button[type="submit"]')?.disabled).toBeTrue();
    component.patientForm.patchValue({ treatment_sessions: 8, treatment_done: 2, treatment_price: '240', treatment_amount_paid: '100' });
    fixture.detectChanges();
    expect(component.treatmentRemaining).toBe(6);
    expect(component.treatmentPriceTotal).toBe(240);

    choose('none');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('none');
    expect(fixture.nativeElement.textContent).not.toContain('Nom du pack');
    choose('single');
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(12);
    expect(component.patientForm.get('treatment_price')?.value).toBe('10');
    choose('none');
    choose('pack');
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(8);
    expect(component.patientForm.get('treatment_price')?.value).toBe('240');
    choose('none');
  });

  it('keeps the detail modal close button available and removes its edit action', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.showDetailsModal = true;
    component.selectedPatient = { P_id: 1, P_nom: 'Test', P_prenom: 'Patient', P_region: 'Tunis' } as any;
    fixture.detectChanges();

    const modal: HTMLElement = fixture.nativeElement.querySelector('.patient-details-modal');
    expect(getComputedStyle(modal).overflow).toBe('hidden');
    expect(modal.querySelector('.patient-detail-header-actions button:not(.assign-pack-button):not(.close-detail)')).toBeNull();
    expect(modal.querySelector('.assign-pack-button')?.textContent).toContain('Attribuer un pack');
    expect(getComputedStyle(modal.querySelector('.patient-details-header') as HTMLElement).position).toBe('relative');
    expect(getComputedStyle(modal.querySelector('.patient-details-body') as HTMLElement).overflowY).toBe('auto');
    const close = modal.querySelector<HTMLButtonElement>('.close-detail');
    expect(close?.querySelector('svg')).not.toBeNull();
    expect(getComputedStyle(close as HTMLElement).display).toBe('grid');
    expect(getComputedStyle(close as HTMLElement).visibility).toBe('visible');
    expect(getComputedStyle(close as HTMLElement).opacity).toBe('1');
    expect(getComputedStyle(close as HTMLElement).width).toBe('36px');
    expect(getComputedStyle(close as HTMLElement).height).toBe('36px');
    expect(getComputedStyle(close as HTMLElement).backgroundColor).toBe('rgb(10, 35, 66)');
    expect(getComputedStyle(close as HTMLElement).color).toBe('rgb(255, 255, 255)');
    expect(getComputedStyle(close as HTMLElement).zIndex).toBe('7');
    expect(modal.querySelector('.patient-details-header')?.contains(close as HTMLElement)).toBeTrue();
    const assignPack = modal.querySelector('.assign-pack-button') as HTMLElement;
    expect(close?.getBoundingClientRect().left).toBeGreaterThanOrEqual(assignPack.getBoundingClientRect().right - 1);
    close?.click();
    fixture.detectChanges();
    expect(component.showDetailsModal).toBeFalse();
  });

  it('uses a bounded modal with one scrollable form body and fixed header/footer', () => {
    component.apiAuthenticated = true;
    component.showFormModal = true;
    fixture.detectChanges();

    const modal: HTMLElement = fixture.nativeElement.querySelector('.patient-form-modal');
    const form: HTMLElement = modal.querySelector('.patient-form-container')!;
    expect(getComputedStyle(modal).overflow).toBe('hidden');
    expect(modal.getBoundingClientRect().height).toBeLessThanOrEqual(document.documentElement.clientHeight * .9 + 1);
    expect(getComputedStyle(modal.querySelector('.patient-form-header') as HTMLElement).position).toBe('relative');
    expect(getComputedStyle(form.querySelector('.patient-form-scroll') as HTMLElement).overflowY).toBe('auto');
    expect(getComputedStyle(form.querySelector('.patient-form-footer') as HTMLElement).position).toBe('relative');
    expect(form.querySelectorAll('.patient-form-scroll').length).toBe(1);
  });

  it('searches and selects pathologies in the downward custom form dropdown', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientCreateEnabled = true;
    component.showFormModal = true;
    fixture.detectChanges();

    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.pathology-form-control');
    const select = wrapper.querySelector<HTMLSelectElement>('select[formControlName="pathologyChoice"]')!;
    expect(select).not.toBeNull();
    const firstPathology = component.pathologyGroups[0].values[0];
    select.value = firstPathology;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(firstPathology);
    expect(component.patientForm.get('pathologyChoice')?.value).toBe(firstPathology);
    select.value = component.otherPathologyChoice;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(component.isOtherPathology).toBeTrue();
    expect(fixture.nativeElement.querySelector('input[formControlName="P_c_other"]')).not.toBeNull();
  });

  it('searches and closes the pathology filter dropdown after selection', () => {
    component.apiRole = 'admin';
    fixture.detectChanges();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.patient-filters .pathology-dropdown');
    wrapper.querySelector<HTMLButtonElement>('.pathology-dropdown-trigger')!.click();
    fixture.detectChanges();
    expect(component.pathologyFilterDropdownOpen).toBeTrue();
    const input = wrapper.querySelector<HTMLInputElement>('input[name="pathology-filter-search"]')!;
    input.value = component.pathologyGroups[0].values[0];
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const option = wrapper.querySelector<HTMLButtonElement>('.pathology-option-group button')!;
    const value = option.textContent!.trim();
    option.click();
    fixture.detectChanges();
    expect(component.pathologyFilter).toBe(value);
    expect(component.pathologyFilterDropdownOpen).toBeFalse();
  });

  it('provides responsive patient cards with all row actions', () => {
    component.filteredPatients = [{ P_id: 7, P_nom: 'Test', P_prenom: 'Patient', P_region: 'Tunis', P_tel: '20123456', P_email: 'patient@example.test', P_nbs: 2, P_n: 6, P_c: 'Migraines', P_pt: 100 } as any];
    fixture.detectChanges();

    const cards: HTMLElement = fixture.nativeElement.querySelector('.patient-mobile-list');
    expect(cards).not.toBeNull();
    expect(cards.querySelectorAll('button').length).toBe(3);
    expect(Array.from(cards.querySelectorAll('button')).map(button => button.textContent?.trim())).toEqual(['Voir', 'Modifier', 'Archiver']);
  });

  it('restores the loaded pack values and payment when an edit changes back to its original type', () => {
    component.showFormModal = true;
    component.isEditMode = true;
    (component as any).patchTreatmentFromPack({
      pack_id: 17, treatment_type: 'pack', pack_name: 'OHB 14',
      sessions_total: 14, sessions_completed: 6, pack_price: 1400,
      amount_paid: 900, started_on: '2026-01-10', valid_until: '2026-12-31'
    });
    fixture.detectChanges();

    const option = (mode: string) => Array.from(fixture.nativeElement.querySelectorAll('.treatment-choice button'))
      .find((candidate: any) => candidate.textContent.trim().toLocaleLowerCase('fr').includes(mode === 'single' ? 'unit' : mode)) as HTMLButtonElement;
    option('single').click();
    fixture.detectChanges();
    component.patientForm.patchValue({ treatment_sessions: 8, treatment_price: '100', treatment_amount_paid: '50' });
    option('pack').click();
    fixture.detectChanges();

    expect(component.treatmentType).toBe('pack');
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(14);
    expect(component.patientForm.get('treatment_done')?.value).toBe(6);
    expect(Number(component.patientForm.get('treatment_price')?.value)).toBe(1400);
    expect(Number(component.patientForm.get('treatment_amount_paid')?.value)).toBe(900);
  });

  it('refuses an unsupported treatment type change before sending patient updates', () => {
    component.apiAuthenticated = true;
    component.patientUpdateEnabled = true;
    component.isEditMode = true;
    component.selectedPatient = { P_id: 42, pack_id: 17, treatment_type: 'pack' };
    (component as any).originalTreatmentType = 'pack';
    component.treatmentType = 'single';
    (component.patientForm as any).patchValue({
      P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456',
      P_email: 'test@example.test', P_region: 'Tunis', P_sexe: 'Autre',
      pack_id: 17,
      treatment_mode: 'single', treatment_type: 'single'
    });

    component.savePatient();

    expect(component.saveError).toContain('ne permet pas encore de changer le type');
  });

  it('blocks a historical counter correction when completed exceeds assigned', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.isEditMode = true;
    component.selectedPatient = { P_id: 42, P_nbs: 1, P_n: 2 };
    (component.patientForm as any).patchValue({
      P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456',
      P_email: 'test@example.test', P_region: 'Tunis', P_sexe: 'Autre', P_c: 'Cancer',
      P_nbs: 3, P_n: 2
    });

    component.savePatient();

    expect(component.saveError).toContain('ne peuvent pas dépasser');
  });

  it('identifies incomplete and contradictory counters without changing them', () => {
    expect(component.hasCounterAnomaly({ P_n: 4, P_nbs: 5 })).toBeTrue();
    expect(component.hasCounterAnomaly({ P_n: null, P_nbs: 0 })).toBeTrue();
    expect(component.hasCounterAnomaly({ P_n: 4, P_nbs: 2 })).toBeFalse();
  });

  it('shows counter anomalies in a compact alert and a styled review dialog', () => {
    component.historicalCountersUpdateEnabled = true;
    component.patientUpdateEnabled = true;
    component.counterAnomalies = Array.from({ length: 7 }, (_, i) => ({ P_id: i + 1, P_nom: `Patient ${i + 1}`, P_prenom: 'Test', P_region: 'Tunis', P_n: 4, P_nbs: 5 }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.patient-data-state.error')).toBeNull();
    const openButton: HTMLButtonElement = fixture.nativeElement.querySelector('.counter-anomaly-open');
    expect(openButton.textContent).toContain('Vérifier les 7 dossiers');
    openButton.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.counter-anomaly-card').length).toBe(7);
    expect(fixture.nativeElement.querySelector('.counter-anomaly-correct')).not.toBeNull();
  });

  it('shows historical fields and calculates remaining sessions for any authenticated role when VPS capability is enabled', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'finance';
    component.patientUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.isEditMode = true;
    component.showFormModal = true;
    component.patientForm.patchValue({ P_n: 12, P_nbs: 5 });

    (component as any).syncMutationFormControls();
    fixture.detectChanges();

    const section: HTMLElement = fixture.nativeElement.querySelector('.patient-history-counters');
    expect(section).not.toBeNull();
    expect(section.querySelector('.patient-section-heading')?.textContent).toContain('Compteurs historiques');
    expect(component.patientForm.get('P_n')?.enabled).toBeTrue();
    expect(component.patientForm.get('P_nbs')?.enabled).toBeTrue();
    expect(component.historicalRemaining).toBe(7);
    expect(section.textContent).toContain('Séances restantes');
  });

  it('shows a discreet note and keeps historical controls disabled when the VPS capability is unavailable', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'medical';
    component.historicalCountersUpdateEnabled = false;
    component.isEditMode = true;
    component.patientUpdateEnabled = true;
    component.showFormModal = true;

    (component as any).syncMutationFormControls();
    fixture.detectChanges();

    expect(component.patientForm.get('P_nbs')?.disabled).toBeTrue();
    expect(component.patientForm.get('P_n')?.disabled).toBeTrue();
    expect(fixture.nativeElement.querySelector('.historical-counter-note')?.textContent).toContain('temporairement indisponible');
  });
});
