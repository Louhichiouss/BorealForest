import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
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

  it('selects a centre-scoped doctor without copying another prescription', fakeAsync(()=>{
    component.patientForm.patchValue({P_region:'Tunis'});
    const entry:any={notes:'local',prescription_date:'2026-01-05',pendingFiles:[]};
    const d={id:12,first_name:'Émile',last_name:'Test',centre:'Tunis',specialty:'ORL',phone:'00000000',establishment:'Fictif',status:'active',notes:'non'};
    (component as any).service.getReferringDoctors=()=>of({data:[d,{...d,id:13,centre:'Sfax'},{...d,id:14,specialty:'Autre'}]});
    component.searchDoctors(entry,'EMI');
    tick(210);
    expect(entry.matches.length).toBe(2);
    component.chooseDoctor(entry,d);
    expect(entry).toEqual(jasmine.objectContaining({prescriber_link_candidate_id:12,doctor_phone:'00000000',doctor_establishment:'Fictif',notes:'local',prescription_date:'2026-01-05'}));
  }));

  it('uses the V1 permission contract and respects explicit denials', () => {
    const service = (component as any).service;
    const caps: any = {patientsUpdate: true, packs: true, packPayments: true};
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    service.getMutationCapabilities = () => of({success: 1, capabilities: caps});
    const reload = () => { (component as any).loadMutationCapabilities(); return component.canCorrectPatientPackPayments; };
    expect(reload()).toBeTrue();
    caps.patientPackPaymentCorrections = false;
    expect(reload()).toBeFalse();
    delete caps.patientPackPaymentCorrections;
    caps.packPayments = false;
    expect(reload()).toBeFalse();
    caps.packPayments = true;
    component.apiRole = 'medical';
    expect(reload()).toBeFalse();
  });

  for(const amount of [700,300.001,650,640]) it('sends the absolute payment target '+amount+' without changing quotas',()=>{
    Object.assign(component,{apiAuthenticated:true,apiRole:'admin',patientUpdateEnabled:true,patientTreatmentUpdateEnabled:true,historicalCountersUpdateEnabled:true,packMutationsEnabled:true,packPaymentMutationsEnabled:true,patientPackPaymentCorrectionsEnabled:true,isEditMode:true,showFormModal:true});
    const row={P_id:42,P_nom:'Test',P_prenom:'Exemple',P_tel:'20123456',P_region:'Tunis',P_sexe:'Autre',P_n:10,P_nbs:3,pack_id:17,treatment_type:amount===650 || amount===640 ? 'single' : 'pack',pack_name:'OHB',sessions_total:10,sessions_completed:3,pack_price:900,amount_paid:500};
    component.selectedPatient=row;
    (component.patientForm as any).patchValue(row);
    (component as any).patchTreatmentFromPack(row);
    component.patientForm.patchValue({treatment_amount_paid:String(amount)});
    const update=(component as any).service.updatePatient=jasmine.createSpy().and.returnValue(of(amount===650 || amount===640 ? {success:1} : {success:1,verified_paid:amount}));
    (component as any).service.getPatientPacks = jasmine.createSpy().and.returnValue(of({success:1,data:[{patient_id:42,pack_id:17,amount_paid:650}]}));
    const finish = spyOn(component as any,'savePrescriberIfProvided');
    expect(component.treatmentRemaining).toBe(7);
    expect(component.treatmentBalance).toBe(component.formatDinar(900-amount));
    component.savePatient();
    const body=update.calls.mostRecent().args[0];
    expect(update).toHaveBeenCalledTimes(1);
    expect(finish.calls.count()).toBe(amount===640 ? 0 : 1);
    expect(body.treatment_type).toBeUndefined();
    expect(body.amount_paid).toBe(amount);
    expect(body.expected_amount_paid).toBe(500);
    expect(body.sessions_total).toBeUndefined();
    expect(body.P_n).toBeUndefined();
  });

  it('counts the first ten sessions only once',()=>{
    Object.assign(component,{apiAuthenticated:true,apiRole:'admin',patientCreateEnabled:true,historicalCountersUpdateEnabled:true,patientsCreateWithPackEnabled:true,packMutationsEnabled:true});
    const create=(component as any).service.createPatient=jasmine.createSpy().and.returnValue(of({success:1,patient_id:77}));
    spyOn(component as any,'savePrescriberIfProvided');
    component.openAddModal();
    component.selectTreatmentType('pack');
    component.patientForm.patchValue({P_nom:'Test',P_prenom:'Dossier',P_tel:'20123456',P_region:'Tunis',P_sexe:'Autre',P_n:10,P_nbs:0,treatment_sessions:10,treatment_done:0,treatment_name:'OHB',treatment_started_on:'2026-12-01',treatment_price:'900',treatment_amount_paid:'0'});
    component.savePatient();
    const body=create.calls.mostRecent().args[0];
    expect(body.initial_counters.planned_sessions+body.initial_pack.sessions).toBe(10);
    expect(body.initial_pack.sessions_completed).toBe(0);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('applies reviewed OCR values only to empty profile and prescription fields without changing global or pack counters', () => {
    component.patientForm.patchValue({ P_nom: 'Nom existant', P_prenom: '', P_tel: '', P_n: 24, P_nbs: 16, treatment_sessions: 5, treatment_done: 1 });
    component.prescriptionEntries = [{ doctor_name: '', doctor_specialty: '', doctor_phone: '', doctor_establishment: '', prescription_date: '', notes: '', pendingFiles: [] }];
    const file = new File(['anonymized test image'], 'test-order.png', { type: 'image/png' });
    spyOn((component as any).popup, 'notify');

    component.onOcrApplied({ draft: {
      patientFirstName: 'Lina', patientLastName: 'OCR', patientPhone: '21626123456', patientBirthDate: '1990-01-01', patientAge: '36',
      doctorFirstName: 'Sami', doctorLastName: 'Test', doctorSpecialty: 'Test', doctorPhone: '71234567', doctorMobile: '', doctorFax: '',
      doctorAddress: 'Rue Test', doctorEmail: '', doctorRegistration: '', prescriptionDate: '2026-12-01', prescribedSessions: '5',
      indication: 'Indication de test', rawText: 'anonymized test text', confidence: 95, fieldConfidence: {}
    }, file, selectedFields: ['patientFirstName', 'patientPhone', 'doctorFirstName', 'doctorLastName'], attachSourceDocument: true, patientId: null, doctorId: null });

    expect(component.patientForm.get('P_nom')?.value).toBe('Nom existant');
    expect(component.patientForm.get('P_prenom')?.value).toBe('Lina');
    expect(component.patientForm.get('P_tel')?.value).toBe('26123456');
    expect(component.patientForm.get('P_n')?.value).toBe(24);
    expect(component.patientForm.get('P_nbs')?.value).toBe(16);
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(5);
    expect(component.patientForm.get('treatment_done')?.value).toBe(1);
    expect(component.prescriptionEntries[0].doctor_name).toBe('Sami Test');
    expect(component.prescriptionEntries[0].pendingFiles).toContain(file);
  });

  it('replaces only the individual existing patient fields explicitly selected for OCR', () => {
    component.patientForm.patchValue({ P_nom: 'Ancien nom', P_prenom: 'Ancien prénom', P_n: 7, P_nbs: 3 });
    spyOn((component as any).popup, 'notify');
    const draft = { patientFirstName: 'Nouveau', patientLastName: 'Nom', patientPhone: '', patientBirthDate: '', patientAge: '', doctorFirstName: '', doctorLastName: '', doctorSpecialty: '', doctorPhone: '', doctorMobile: '', doctorFax: '', doctorAddress: '', doctorEmail: '', doctorRegistration: '', prescriptionDate: '', prescribedSessions: '9', indication: '', rawText: '', confidence: 88, fieldConfidence: {} };
    component.onOcrApplied({ draft, file: new File([''], 'anonymized.pdf', { type: 'application/pdf' }), selectedFields: ['patientFirstName', 'patientLastName'], attachSourceDocument: false, patientId: null, doctorId: null });
    expect(component.patientForm.get('P_nom')?.value).toBe('Nom');
    expect(component.patientForm.get('P_prenom')?.value).toBe('Nouveau');
    expect(component.patientForm.get('P_n')?.value).toBe(7);
    expect(component.patientForm.get('P_nbs')?.value).toBe(3);
  });

  it('keeps manual patient creation valid with no OCR, doctor or prescription', () => {
    component.patientForm.patchValue({ P_nom: 'Patient', P_prenom: 'Spontané', P_region: 'Tunis', P_sexe: 'F', source_marketing: 'Accueil spontané' });
    expect(component.patientForm.valid).toBeTrue();
    expect(component.prescriptionEntries.length).toBe(0);
    expect(component.patientForm.get('source_marketing')?.value).toBe('Accueil spontané');
  });

  it('does not alter marketing source, prescription or counters when no OCR field was selected', () => {
    component.patientForm.patchValue({ source_marketing: 'Instagram', P_n: 24, P_nbs: 16 });
    component.prescriptionEntries = [];
    spyOn((component as any).popup, 'notify');
    const draft = { patientFirstName: 'Lina', patientLastName: 'Test', patientPhone: '26123456', patientBirthDate: '', patientAge: '', doctorFirstName: 'Sami', doctorLastName: 'Test', doctorSpecialty: 'Pneumologie', doctorPhone: '', doctorMobile: '', doctorFax: '', doctorAddress: '', doctorEmail: '', doctorRegistration: '', prescriptionDate: '', prescribedSessions: '5', indication: '', rawText: '', confidence: 91, fieldConfidence: {} };
    component.onOcrApplied({ draft, file: new File(['anonymized'], 'stamp.png', { type: 'image/png' }), selectedFields: [], attachSourceDocument: false, patientId: null, doctorId: null });
    expect(component.patientForm.get('source_marketing')?.value).toBe('Instagram');
    expect(component.patientForm.get('P_n')?.value).toBe(24);
    expect(component.patientForm.get('P_nbs')?.value).toBe(16);
    expect(component.prescriptionEntries.length).toBe(0);
  });

  it('persists an explicitly confirmed doctor link with the patient prescription record', () => {
    component.patientMedicalDocumentsEnabled = true;
    component.isEditMode = false;
    component.prescriptionEntries = [{ doctor_name: 'Dr Test', doctor_specialty: 'OHB', prescriber_doctor_id: 71, prescriber_link_candidate_id: 71, doctor_link_confirmed: true, prescription_date: '', notes: '', pendingFiles: [] }];
    const service = (component as any).service;
    service.updatePatientPrescriptions = jasmine.createSpy('updatePatientPrescriptions').and.returnValue(of({ success: 1, prescription_id: 301 }));
    const done = jasmine.createSpy('done');

    (component as any).savePrescriberIfProvided(42, done);

    expect(service.updatePatientPrescriptions).toHaveBeenCalledWith('create', jasmine.objectContaining({ patient_id: 42, prescriber_doctor_id: 71, doctor_link_confirmed: true }));
    expect(done).toHaveBeenCalled();
  });

  it('does not persist an OCR doctor candidate until its relationship is confirmed', () => {
    component.patientMedicalDocumentsEnabled = true;
    component.isEditMode = false;
    component.prescriptionEntries = [{ doctor_name: 'Dr Test', prescriber_link_candidate_id: 71, prescriber_doctor_id_original: null, doctor_link_confirmed: false, prescription_date: '', notes: '', pendingFiles: [] }];
    const service = (component as any).service;
    service.updatePatientPrescriptions = jasmine.createSpy('updatePatientPrescriptions').and.returnValue(of({ success: 1, prescription_id: 302 }));

    (component as any).savePrescriberIfProvided(42, jasmine.createSpy('done'));

    expect(service.updatePatientPrescriptions).toHaveBeenCalledWith('create', jasmine.objectContaining({ prescriber_doctor_id: null, doctor_link_confirmed: false }));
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

    expect(fixture.nativeElement.querySelectorAll('.treatment-choice button').length).toBe(2);
    choose('pack');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('pack');
    expect(fixture.nativeElement.textContent).toContain('Nom du pack');
    expect(fixture.nativeElement.textContent).toContain('Nombre de séances du pack');
    expect(fixture.nativeElement.querySelector('[formControlName=P_n]')).toBeNull();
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
    expect(fixture.nativeElement.querySelectorAll('.treatment-choice button').length).toBe(2);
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
    expect(option('single')).toBeUndefined();
    fixture.detectChanges();

    expect(component.treatmentType).toBe('pack');
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(14);
    expect(component.patientForm.get('treatment_done')?.value).toBe(6);
    expect(Number(component.patientForm.get('treatment_price')?.value)).toBe(1400);
    expect(Number(component.patientForm.get('treatment_amount_paid')?.value)).toBe(900);
  });

  it('updates an existing documented pack from the patient form with reconciled counters and type', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.packMutationsEnabled = true;
    component.packPaymentMutationsEnabled = true;
    component.patientPackPaymentCorrectionsEnabled = true;
    const service = (component as any).service;
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1 }));
    service.getpatient = jasmine.createSpy('getpatient').and.returnValue(of({ success: 1, data: [], total_pages: 1 }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_patientId: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.isEditMode = true;
    component.showFormModal = true;
    component.selectedPatient = { P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 10, P_nbs: 2, P_pt: 100, pack_id: 17, treatment_type: 'pack', sessions_total: 6, sessions_completed: 1, amount_paid: 100 };
    (component as any).originalTreatmentType = 'pack';
    component.treatmentType = 'pack';
    (component.patientForm as any).patchValue({
      P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456',
      P_email: 'test@example.test', P_region: 'Tunis', P_sexe: 'Autre',
      P_n: 10, P_nbs: 2,
      pack_id: 17,
      pack_base_sessions_total: 6, pack_base_sessions_completed: 1,
      treatment_mode: 'pack', treatment_type: 'pack', treatment_name:'OHB', treatment_sessions: 8, treatment_done: 2,
      treatment_price: '160', treatment_amount_paid: '100', treatment_started_on: '', treatment_valid_until: ''
    });

    component.savePatient();

    const request = update.calls.mostRecent().args[0] as any;
    expect(request).toEqual(jasmine.objectContaining({
      pack_id: 17, sessions_total: 8, expected_sessions_total: 6,
      sessions_completed: 2, expected_sessions_completed: 1,
      pack_name: 'OHB', pack_price: 160
    }));
    expect(request.P_n).toBeUndefined();
    expect(request.P_nbs).toBeUndefined();
    expect(request.treatment_operation).toBeUndefined();
    expect(component.saveError).toBe('');
  });

  it('saves profile and global counter edits with blank unchanged pack fields without triggering pack validation', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.packMutationsEnabled = true;
    component.isEditMode = true;
    component.showFormModal = true;
    component.treatmentType = 'pack';
    component.selectedPatient = { P_id: 42, P_nom: 'Avant', P_prenom: 'Patient', P_tel: '20123456', P_email: '', P_region: 'Tunis', P_sexe: 'Autre', P_n: 24, P_nbs: 16, pack_id: 17, treatment_type: 'pack', pack_name: 'OHB', sessions_total: 5, sessions_completed: 1, pack_price: 460, amount_paid: 460, started_on: '', first_session_planned_at: null, valid_until: null };
    (component as any).originalTreatmentType = 'pack';
    const service = (component as any).service;
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1 }));
    service.getpatient = jasmine.createSpy('getpatient').and.returnValue(of({ success: 1, data: [], total_pages: 1 }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_id: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.patientForm.patchValue({ P_id: 42, P_nom: 'Après', P_prenom: 'Patient', P_tel: '20123456', P_email: '', P_region: 'Tunis', P_sexe: 'Autre', P_n: 23, P_nbs: 15, pack_id: 17, treatment_mode: 'pack', treatment_type: 'pack', treatment_name: '', treatment_sessions: '', treatment_done: '', treatment_price: '', treatment_amount_paid: '', treatment_started_on: '', treatment_first_session: '', treatment_valid_until: '' } as any);

    component.savePatient();

    expect(component.saveError).not.toBe('Vérifiez le type de traitement, les séances, les montants et les dates.');
    expect(update).toHaveBeenCalled();
    const request = update.calls.mostRecent().args[0] as any;
    expect(request.P_nom).toBe('Après');
    expect(request.P_n).toBe(23);
    expect(request.P_nbs).toBe(15);
    expect(request.pack_id).toBeUndefined();
    expect(request.sessions_total).toBeUndefined();
    expect(request.sessions_completed).toBeUndefined();
    expect(request.pack_price).toBeUndefined();
    expect(request.amount_paid).toBeUndefined();
  });

  it('accepts comma and point money formats and blank optional dates when an existing treatment changes', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.packMutationsEnabled = true;
    component.packPaymentMutationsEnabled = true;
    component.patientPackPaymentCorrectionsEnabled = true;
    component.isEditMode = true;
    component.showFormModal = true;
    component.treatmentType = 'pack';
    component.selectedPatient = { P_id: 42, P_nom: 'Patient', P_prenom: 'Test', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 24, P_nbs: 16, pack_id: 17, treatment_type: 'pack', pack_name: 'OHB', sessions_total: 5, sessions_completed: 1, pack_price: 460, amount_paid: 460, started_on: '', first_session_planned_at: null, valid_until: null };
    (component as any).originalTreatmentType = 'pack';
    const service = (component as any).service;
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1, verified_paid: "460.500" }));
    service.getpatient = jasmine.createSpy('getpatient').and.returnValue(of({ success: 1, data: [], total_pages: 1 }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_id: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.patientForm.patchValue({ P_id: 42, P_nom: 'Patient', P_prenom: 'Test', P_tel: '20123456', P_email: '', P_region: 'Tunis', P_sexe: 'Autre', P_n: 24, P_nbs: 16, pack_id: 17, pack_base_sessions_total: 5, pack_base_sessions_completed: 1, treatment_mode: 'pack', treatment_type: 'pack', treatment_name: 'OHB', treatment_sessions: 6, treatment_done: 1, treatment_price: '460,500', treatment_amount_paid: '460.5', treatment_started_on: '', treatment_first_session: '', treatment_valid_until: '' } as any);

    component.savePatient();

    expect(component.saveError).toBe('');
    const request = update.calls.mostRecent().args[0] as any;
    expect(request.sessions_total).toBe(6);
    expect(request.pack_price).toBe(460.5);
    expect(request.amount_paid).toBe(460.5);
    expect(request.pack_started_on).toBeUndefined();
    expect(request.valid_until).toBeUndefined();
  });

  it('submits simultaneous profile, dossier-counter and treatment changes in one patient request', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.packMutationsEnabled = true;
    component.isEditMode = true;
    component.showFormModal = true;
    component.treatmentType = 'pack';
    component.selectedPatient = { P_id: 42, P_nom: 'Avant', P_prenom: 'Test', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 24, P_nbs: 16, pack_id: 17, treatment_type: 'pack', pack_name: 'OHB', sessions_total: 5, sessions_completed: 1, pack_price: 460, amount_paid: 460, started_on: '', first_session_planned_at: null, valid_until: null };
    (component as any).originalTreatmentType = 'pack';
    const service = (component as any).service;
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1 }));
    service.getpatient = jasmine.createSpy('getpatient').and.returnValue(of({ success: 1, data: [], total_pages: 1 }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_id: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.patientForm.patchValue({ P_id: 42, P_nom: 'Après', P_prenom: 'Test', P_tel: '20123456', P_email: '', P_region: 'Tunis', P_sexe: 'Autre', P_n: 25, P_nbs: 16, pack_id: 17, pack_base_sessions_total: 5, pack_base_sessions_completed: 1, treatment_mode: 'pack', treatment_type: 'pack', treatment_name: 'OHB', treatment_sessions: 6, treatment_done: 1, treatment_price: '', treatment_amount_paid: '', treatment_started_on: '', treatment_first_session: '', treatment_valid_until: '' } as any);

    component.savePatient();

    expect(component.saveError).toBe('');
    const request = update.calls.mostRecent().args[0] as any;
    expect(request.P_nom).toBe('Après');
    expect(request.P_n).toBe(25);
    expect(request.P_nbs).toBe(16);
    expect(request.pack_id).toBe(17);
    expect(request.sessions_total).toBe(6);
    expect(request.expected_sessions_total).toBe(5);
    expect(request.sessions_completed).toBeUndefined();
  });

  it('removes the current treatment from the same form using an idempotent cancellation operation', async () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.packMutationsEnabled = true;
    component.isEditMode = true;
    component.showFormModal = true;
    component.selectedPatient = { P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 10, P_nbs: 2, pack_id: 17, treatment_type: 'pack' };
    const service = (component as any).service;
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1 }));
    spyOn((component as any).popup, 'confirm').and.returnValue(Promise.resolve(true));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_patientId: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.patientForm.patchValue({ P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 10, P_nbs: 2, pack_id: 17 } as any);
    component.selectTreatmentType('none');

    await component.savePatient();

    const request = update.calls.mostRecent().args[0] as any;
    expect(request.treatment_operation).toEqual(jasmine.objectContaining({
      action: 'cancel_current_pack', pack_id: 17, expected_P_n: 10, expected_P_nbs: 2
    }));
    expect(request.treatment_operation.request_id.length).toBeGreaterThanOrEqual(8);
    expect(component.saveError).toBe('');
  });

  it('submits historical counter corrections without requiring a manual reason', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.isEditMode = true;
    component.showFormModal = true;
    component.selectedPatient = { P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 4, P_nbs: 1, pack_id: null };
    const service = (component as any).service;
    const update = service.updatePatient = jasmine.createSpy('updatePatient').and.returnValue(of({ success: 1 }));
    service.getpatient = jasmine.createSpy('getpatient').and.returnValue(of({ success: 1, data: [], total_pages: 1 }));
    service.notifyPatientDataChanged = jasmine.createSpy('notifyPatientDataChanged');
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_patientId: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.patientForm.patchValue({ P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 5, P_nbs: 2 } as any);

    component.savePatient();

    const request = update.calls.mostRecent().args[0] as any;
    expect(request.P_n).toBe(5);
    expect(request.P_nbs).toBe(2);
    expect(request.counter_correction_reason).toBeUndefined();
    expect(component.saveError).toBe('');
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
    expect(section.querySelector('.patient-section-heading')?.textContent).toContain('Compteurs de séances');
    expect(component.patientForm.get('P_n')?.enabled).toBeTrue();
    expect(component.patientForm.get('P_nbs')?.enabled).toBeTrue();
    expect(component.historicalRemaining).toBe(7);
    expect(section.textContent).toContain('Séances restantes');
  });

  it('keeps editable session counters visible in Add patient while no treatment is selected', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientCreateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.openAddModal();
    component.patientForm.patchValue({ P_n: 7, P_nbs: 3 });
    fixture.detectChanges();

    const section: HTMLElement = fixture.nativeElement.querySelector('.patient-history-counters');
    expect(section).not.toBeNull();
    expect(section.querySelector('[formcontrolname="P_n"]')).not.toBeNull();
    expect(section.querySelector('[formcontrolname="P_nbs"]')).not.toBeNull();
    expect(component.patientForm.get('P_n')?.enabled).toBeTrue();
    expect(component.patientForm.get('P_nbs')?.enabled).toBeTrue();
    expect(component.historicalRemaining).toBe(4);
  });

  it('keeps dossier counters separate from the selected pack counters', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.patientTreatmentUpdateEnabled = true;
    component.packMutationsEnabled = true;
    component.isEditMode = true;
    component.treatmentType = 'pack';
    component.showFormModal = true;
    component.selectedPatient = { P_id: 22, P_n: 24, P_nbs: 16, sessions_total: 5, sessions_completed: 1 };
    (component.patientForm as any).patchValue({ P_n: 24, P_nbs: 16 });
    (component as any).patchTreatmentFromPack({ pack_id: 22, treatment_type: 'pack', sessions_total: 5, sessions_completed: 1 });
    fixture.detectChanges();

    const section: HTMLElement = fixture.nativeElement.querySelector('.patient-history-counters');
    expect(section).not.toBeNull();
    expect(section.textContent).toContain('Séances restantes');
    expect(section.querySelector('[formcontrolname="P_n"]')).not.toBeNull();
    expect(section.querySelector('[formcontrolname="P_nbs"]')).not.toBeNull();
    expect(component.historicalRemaining).toBe(8);
    expect(component.patientForm.get('P_n')?.value).toBe(24);
    expect(component.patientForm.get('P_nbs')?.value).toBe(16);
    expect(component.patientForm.get('treatment_sessions')?.value).toBe(5);
    expect(component.patientForm.get('treatment_done')?.value).toBe(1);
    expect(component.treatmentRemaining).toBe(4);
    component.selectTreatmentType('single');
    expect(component.patientForm.get('P_n')?.value).toBe(24);
    expect(component.patientForm.get('P_nbs')?.value).toBe(16);
  });

  it('sends no-treatment counters for a new dossier without changing the treatment mode', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientCreateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    const service = (component as any).service;
    const create = service.createPatient = jasmine.createSpy('createPatient').and.returnValue(of({ success: 1, patient_id: 77 }));
    spyOn(component as any, 'savePrescriberIfProvided').and.callFake((_patientId: number, done: () => void) => done());
    spyOn(component, 'loadPatients');
    component.openAddModal();
    component.patientForm.patchValue({ P_nom: 'Test', P_prenom: 'Historique', P_tel: '20123456', P_region: 'Tunis', P_sexe: 'Autre', P_n: 7, P_nbs: 3 });

    component.savePatient();

    expect(create).toHaveBeenCalled();
    expect(create.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ P_n: 7, P_nbs: 3, treatment_type: 'none' }));
  });

  it('deduplicates identical doctor records, removes their section immediately, and restores it with the styled undo button', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.showFormModal = true;
    component.patientUpdateEnabled = true;
    component.patientMedicalDocumentsEnabled = true;
    const service = (component as any).service;
    service.getPatientMedicalRecord = jasmine.createSpy('getPatientMedicalRecord').and.returnValue(of({ success: 1, data: [
      { id: 101, doctor_name: 'Dr. Test', doctor_specialty: 'OHB', prescription_date: '2026-01-01', notes: 'Prescription A', files: [] },
      { id: 102, doctor_name: 'Dr. Test', doctor_specialty: 'OHB', prescription_date: '2026-01-01', notes: 'Prescription A', files: [] }
    ] }));
    component.isEditMode = true;
    (component as any).loadMedicalRecordLists(55);
    fixture.detectChanges();

    expect(component.prescriptionEntries.length).toBe(1);
    expect(component.prescriptionEntries[0].duplicateEntries.length).toBe(1);
    const remove: HTMLButtonElement = fixture.nativeElement.querySelector('.remove-prescriber-icon');
    expect(remove).not.toBeNull();
    remove.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.prescription-entry')).toBeNull();
    expect(component.prescriptionsPendingArchive.length).toBe(1);
    const restore: HTMLButtonElement = fixture.nativeElement.querySelector('.restore-archived-prescription');
    expect(restore).not.toBeNull();
    restore.click();
    fixture.detectChanges();
    expect(component.prescriptionEntries.length).toBe(1);
    expect(component.prescriptionsPendingArchive.length).toBe(0);
  });

  it('creates identical new medical records once and uses the returned id on later saves', () => {
    component.apiAuthenticated = true;
    component.patientMedicalDocumentsEnabled = true;
    component.isEditMode = true;
    const service = (component as any).service;
    const updateMedical = service.updatePatientPrescriptions = jasmine.createSpy('updatePatientPrescriptions').and.returnValue(of({ success: 1, prescription_id: 501 }));
    service.getPatientMedicalRecord = jasmine.createSpy('getPatientMedicalRecord').and.returnValue(of({ success: 1, data: [
      { id: 501, doctor_name: 'Dr. Test', doctor_specialty: 'OHB', prescription_date: '2026-01-01', notes: 'Prescription A', files: [] }
    ] }));
    const done = jasmine.createSpy('done');
    component.prescriptionEntries = [
      { doctor_name: 'Dr. Test', doctor_specialty: 'OHB', prescription_date: '2026-01-01', notes: 'Prescription A', pendingFiles: [] },
      { doctor_name: 'Dr. Test', doctor_specialty: 'OHB', prescription_date: '2026-01-01', notes: 'Prescription A', pendingFiles: [] }
    ];

    (component as any).savePrescriberIfProvided(55, done);
    (component as any).savePrescriberIfProvided(55, done);

    expect(updateMedical.calls.allArgs().filter(args => args[0] === 'create').length).toBe(1);
    expect(updateMedical.calls.allArgs().some(args => args[0] === 'update' && (args[1] as any).prescription_id === 501)).toBeTrue();
    expect(component.prescriptionEntries[0].prescription_id).toBe(501);
    expect(done).toHaveBeenCalledTimes(2);
  });

  it('archives a removed duplicate group only when the patient form is saved', () => {
    component.patientMedicalDocumentsEnabled = true;
    component.prescriptionEntries = [];
    component.prescriptionsPendingArchive = [{
      prescription_id: 101,
      duplicateEntries: [{ prescription_id: 102 }]
    }];
    const service = (component as any).service;
    const updateMedical = service.updatePatientPrescriptions = jasmine.createSpy('updatePatientPrescriptions').and.returnValue(of({ success: 1 }));
    service.getPatientMedicalRecord = jasmine.createSpy('getPatientMedicalRecord').and.returnValue(of({ success: 1, data: [] }));
    const done = jasmine.createSpy('done');

    (component as any).savePrescriberIfProvided(55, done);

    expect(updateMedical.calls.allArgs().map(args => [(args[0] as string), Number((args[1] as any).prescription_id)])).toEqual([
      ['archive', 101], ['archive', 102]
    ]);
    expect(done).toHaveBeenCalled();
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
