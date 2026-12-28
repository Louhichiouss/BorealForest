import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { Patient } from '../model/user';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';
import { PATIENT_PATHOLOGY_GROUPS, PATIENT_PATHOLOGY_LEGACY, PATIENT_PATHOLOGY_OPTIONS, PATIENT_PATHOLOGY_OTHER } from '../shared/patient-pathologies';
import { Subscription } from 'rxjs';
import { PrescriptionOcrApplied } from '../shared/prescription-ocr.component';
import { PrescriptionOcrDraft, PrescriptionOcrFieldKey } from '../shared/prescription-ocr.service';
import { PrescriptionOcrHandoffService, PrescriptionPatientHandoff } from '../shared/prescription-ocr-handoff.service';

@Component({
  selector: 'app-patient',
  templateUrl: './patient.component.html',
  styleUrls: ['./patient.component.css']
})
export class PatientComponent implements OnInit, OnDestroy {
  treatmentType: 'none' | 'single' | 'pack' = 'none';
  private originalTreatmentType: 'none' | 'single' | 'pack' = 'none';
  private treatmentTypeTouched = false;
  private treatmentDrafts: Partial<Record<'none' | 'single' | 'pack', Record<string, unknown>>> = {};
  patients: Patient[] = [];
  filteredPatients: Patient[] = [];
  totalPatients = 0;
  currentPage = 1;
  pageSize = 20;
  totalPages = 0;
  historicalReadOnly = true;
  patientCreateEnabled = false;
  patientUpdateEnabled = false;
  historicalCountersUpdateEnabled = false;
  packMutationsEnabled = false;
  packPaymentMutationsEnabled = false;
  rfidCardsEnabled = false;
  initialPackRetryLocked = false;
  legacyReconciliationMode = false;
  private existingTreatmentRequestId: string | null = null;
  private existingPaymentRequestId: string | null = null;
  patientsCreateWithPackEnabled = false;
  patientTreatmentUpdateEnabled = false;
  patientMedicalDocumentsEnabled = false;
  patientPackPaymentCorrectionsEnabled = false;
  patientArchiveEnabled = false;
  patientsLoading = false;
  patientsLoadError = '';
  counterAnomalies: any[] = [];
  counterAnomaliesLoading = false;
  counterAnomaliesError = '';
  showCounterAnomaliesModal = false;
  apiAuthenticated = false;
  apiRole = '';
  savingPatient = false;
  confirmingTreatmentRemoval = false;
  saveError = '';

  searchText = '';
  centerFilter = '';
  pathologyFilter = '';
  pathologyFilterSearch = '';
  pathologyDropdownOpen = false;
  pathologyFilterDropdownOpen = false;
  pathologyValues: string[] = [...PATIENT_PATHOLOGY_OPTIONS];
  readonly pathologyGroups = PATIENT_PATHOLOGY_GROUPS;
  readonly otherPathologyChoice = PATIENT_PATHOLOGY_OTHER;
  readonly legacyPathologyChoice = PATIENT_PATHOLOGY_LEGACY;
  am = 0;

  tunisCount = 0;
  sousseCount = 0;
  sfaxCount = 0;
logo = '';
photo = '';
  showFormModal = false;
  showDetailsModal = false;
  patientHistoryLoading = false;
  patientHistoryError = '';
  patientPacksLoading = false;
  patientPacksError = '';
  patientSessions: any[] = [];
  patientAppointments: any[] = [];
  patientPackHistory: any[] = [];
  patientPrescriptions: any[] = [];
  patientDoctors: any[] = [];
  prescriptionEntries: any[] = [];
  prescriptionsPendingArchive: any[] = [];
  pendingPrescriptionFiles: File[] = [];
  patientPrescriptionsError = '';
  prescriptionUploading = false;
  patientPrescriber: any = null;
  treatmentLoading = false;
  legacyPatientBalance: any = null;
  isEditMode = false;
  selectedPatient: any = null;

  todayDate = new Date();

  patientForm = this.fb.group({
    P_id: [null],
    P_nom: ['', [Validators.required, Validators.maxLength(120)]],
    P_prenom: ['', [Validators.required, Validators.maxLength(120)]],
    P_tel: ['', [Validators.pattern(/^[2-9][0-9]{7}$/)]],
    P_email: ['', [Validators.email]],
    P_region: ['', Validators.required],
    P_c: ['', Validators.maxLength(160)],
    pathologyChoice: [''],
    pathologySearch: [''],
    P_c_other: ['', Validators.maxLength(160)],
    P_sexe: ['', Validators.required],
    source_marketing: ['', Validators.maxLength(50)],
    P_notes: ['', Validators.maxLength(10000)],
    P_nbs: [0, [Validators.required, Validators.min(0), Validators.max(100000)]],
    P_n: [0, [Validators.required, Validators.min(0), Validators.max(100000)]],
    treatment_mode: ['none'],
    treatment_type: ['pack'],
    treatment_name: [''],
    // Pack fields are optional while editing an existing dossier. They are
    // validated only when a treatment is actually being created or changed.
    treatment_sessions: [1, [Validators.min(1), Validators.max(100000)]],
    treatment_done: [0, [Validators.min(0), Validators.max(100000)]],
    treatment_price: [''],
    treatment_amount_paid: ['0'],
    treatment_started_on: [''],
    treatment_first_session: [''],
    treatment_valid_until: [''],
    treatment_card_uid: [''],
    historical_paid_confirmed: [false],
    physician_name: ['', Validators.maxLength(200)],
    physician_specialty: ['', Validators.maxLength(120)],
    physician_phone: ['', Validators.maxLength(40)],
    physician_prescribed_on: [''],
    physician_facility: ['', Validators.maxLength(200)],
    pack_id: [null], pack_name: [''], pack_sessions_total: [null], pack_sessions_completed: [null],
    pack_price: [''], pack_amount_paid: [''], pack_started_on: [''], pack_valid_until: [''],
    pack_base_sessions_total: [null as number | null], pack_base_sessions_completed: [null as number | null]
  });

  constructor(
    private appComponent: AppComponent,
    private service: ServiceService,
    private fb: FormBuilder,
    private router: Router,
    private route: ActivatedRoute,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService,
    private popup: AdminPopupService,
    private ocrHandoff: PrescriptionOcrHandoffService
  ) {}

  ocrPatientCandidates: any[] = [];
  ocrDoctorCandidates: any[] = [];
  private pendingOcrHandoff: PrescriptionPatientHandoff | null = null;

  get ocrWritableFields(): PrescriptionOcrFieldKey[] {
    return ['patientFirstName', 'patientLastName', 'patientPhone', 'doctorFirstName', 'doctorLastName', 'doctorSpecialty', 'doctorPhone', 'doctorMobile', 'doctorAddress', 'prescriptionDate', 'indication'];
  }
  get ocrExistingValues(): Partial<Record<PrescriptionOcrFieldKey, string>> {
    const entry = this.prescriptionEntries.find(row => !row.prescription_id) || this.prescriptionEntries[0] || {};
    const doctorName = String(entry.doctor_name || this.patientForm.get('physician_name')?.value || '').trim();
    const doctorParts = doctorName.split(/\s+/);
    return {
      patientFirstName: String(this.patientForm.get('P_prenom')?.value || ''), patientLastName: String(this.patientForm.get('P_nom')?.value || ''),
      patientPhone: String(this.patientForm.get('P_tel')?.value || ''), doctorFirstName: doctorParts.shift() || '', doctorLastName: doctorParts.join(' '),
      doctorSpecialty: String(entry.doctor_specialty || this.patientForm.get('physician_specialty')?.value || ''),
      doctorPhone: String(entry.doctor_phone || this.patientForm.get('physician_phone')?.value || ''),
      doctorMobile: String(entry.doctor_phone || this.patientForm.get('physician_phone')?.value || ''),
      doctorAddress: String(entry.doctor_establishment || this.patientForm.get('physician_facility')?.value || ''),
      prescriptionDate: String(entry.prescription_date || this.patientForm.get('physician_prescribed_on')?.value || ''),
      indication: String(this.patientForm.get('P_c_other')?.value || this.patientForm.get('P_c')?.value || '')
    };
  }

  onOcrRecognized(draft: PrescriptionOcrDraft): void {
    this.ocrPatientCandidates = [];
    this.ocrDoctorCandidates = [];
    const patientQuery = `${draft.patientFirstName} ${draft.patientLastName}`.trim();
    if (patientQuery) this.service.getpatient(this.patientForm.get('P_region')?.value || undefined, 1, 20, patientQuery).subscribe({
      next: response => { this.ocrPatientCandidates = Array.isArray(response?.data) ? response.data : Array.isArray(response?.items) ? response.items : []; },
      error: () => { this.ocrPatientCandidates = []; }
    });
    const doctorQuery = `${draft.doctorFirstName} ${draft.doctorLastName}`.trim();
    if (doctorQuery && typeof this.service.getReferringDoctors === 'function') this.service.getReferringDoctors(doctorQuery, String(this.patientForm.get('P_region')?.value || '')).subscribe({
      next: response => { this.ocrDoctorCandidates = (Array.isArray(response?.data) ? response.data : Array.isArray(response?.items) ? response.items : []).filter((row:any)=>row.status==='active'); },
      error: () => { this.ocrDoctorCandidates = []; }
    });
  }

  loadPrescriberCandidates(centre:string):void {
    if(!centre || typeof this.service.getReferringDoctors!=='function'){this.ocrDoctorCandidates=[];return;}
    this.service.getReferringDoctors('',centre).subscribe({
      next:(response:any)=>{this.ocrDoctorCandidates=(Array.isArray(response?.data)?response.data:Array.isArray(response?.items)?response.items:[]).filter((row:any)=>row.status==='active');},
      error:()=>{this.ocrDoctorCandidates=[];}
    });
  }

  onOcrApplied(event: PrescriptionOcrApplied): void {
    const draft = event.draft;
    const selected = new Set(event.selectedFields || []);
    const applyValue = (control: string, value: string): void => {
      if (!value) return;
      const field = this.patientForm.get(control);
      if (field) field.setValue(value);
    };
    if (selected.has('patientFirstName')) applyValue('P_prenom', draft.patientFirstName);
    if (selected.has('patientLastName')) applyValue('P_nom', draft.patientLastName);
    if (selected.has('patientPhone')) applyValue('P_tel', draft.patientPhone.replace(/^\+?216/, ''));
    if (selected.has('indication')) {
      applyValue('P_c', draft.indication);
      this.patientForm.patchValue({ pathologyChoice: this.otherPathologyChoice, P_c_other: draft.indication }, { emitEvent: false });
    }
    const doctorFieldsSelected = ['doctorFirstName', 'doctorLastName', 'doctorSpecialty', 'doctorPhone', 'doctorMobile', 'doctorAddress', 'prescriptionDate'].some(key => selected.has(key as PrescriptionOcrFieldKey));
    if (doctorFieldsSelected || event.attachSourceDocument || event.doctorId) {
      if (!this.prescriptionEntries.length) this.addPrescriptionEntry();
      let entry = this.prescriptionEntries.find(row => !row.prescription_id) || this.prescriptionEntries[0];
      const setEntry = (key: string, value: string): void => { if (value) entry[key] = value; };
      const currentName = String(entry.doctor_name || '').trim().split(/\s+/);
      const firstName = selected.has('doctorFirstName') ? draft.doctorFirstName : (currentName.shift() || '');
      const lastName = selected.has('doctorLastName') ? draft.doctorLastName : currentName.join(' ');
      if (selected.has('doctorFirstName') || selected.has('doctorLastName')) setEntry('doctor_name', `${firstName} ${lastName}`.trim());
      if (selected.has('doctorSpecialty')) setEntry('doctor_specialty', draft.doctorSpecialty);
      if (selected.has('doctorPhone') || selected.has('doctorMobile')) setEntry('doctor_phone', selected.has('doctorMobile') ? draft.doctorMobile : draft.doctorPhone);
      if (selected.has('doctorAddress')) setEntry('doctor_establishment', draft.doctorAddress);
      if (selected.has('prescriptionDate')) setEntry('prescription_date', draft.prescriptionDate);
      if (event.doctorId) { entry.prescriber_doctor_id = event.doctorId; entry.prescriber_link_candidate_id = event.doctorId; entry.doctor_link_confirmed = true; entry.prescriber_link_cleared = false; }
      if (event.attachSourceDocument && !entry.pendingFiles?.includes(event.file)) entry.pendingFiles = [...(entry.pendingFiles || []), event.file];
    }
    if (selected.size || event.attachSourceDocument) this.popup.notify('Champs sélectionnés préremplis. Vérifiez le formulaire puis enregistrez-le manuellement. Le fichier source reste joint uniquement si vous l’avez choisi. Les compteurs ne sont pas modifiés.', 'success', 'Vérification requise');
  }


  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  private capabilitySubscription?: Subscription;
  private initialPackChangesSubscription?: Subscription;
  private routeSubscription?: Subscription;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private patientRequestId = 0;
  private counterAnomalyRequestId = 0;
  private capabilityRequestId = 0;
  private requestedPatientId: number | null = null;
  private initialPackRequestId: string | null = null;

  ngOnInit(): void {
    this.pendingOcrHandoff = this.ocrHandoff.takePending();
    this.initialPackChangesSubscription = this.patientForm.valueChanges.subscribe(() => {
      if (this.showFormModal) this.treatmentDrafts[this.treatmentType] = this.currentTreatmentDraft();
      if (!this.savingPatient) {
        this.initialPackRequestId = null;
        this.existingTreatmentRequestId = null;
        this.initialPackRetryLocked = false;
      }
    });
    this.routeSubscription = this.route.queryParamMap.subscribe(params => {
      const id = Number(params.get('patient_id'));
      this.requestedPatientId = Number.isInteger(id) && id > 0 ? id : null;
      if (this.apiAuthenticated && this.requestedPatientId) this.openRequestedPatient(this.requestedPatientId);
    });
    this.authSubscription = this.authState.user$.subscribe(user => {
      if (user) this.onApiAuthenticated(user);
      else { this.showCounterAnomaliesModal = false; this.counterAnomalies = []; this.onApiLoggedOut(); }
    });
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      const changed = this.centerFilter !== center;
      this.centerFilter = center;
      if (changed && this.apiAuthenticated) this.loadPatients();
      else this.filteredPatients = [...this.patients];
    });
  }

  ngOnDestroy(): void { this.routeSubscription?.unsubscribe(); this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); this.capabilitySubscription?.unsubscribe(); this.initialPackChangesSubscription?.unsubscribe(); if (this.searchTimer) clearTimeout(this.searchTimer); }

  onApiAuthenticated(user: any = {}): void { this.apiAuthenticated = true; this.apiRole = String(user?.role || ''); this.loadPatients(); this.loadMutationCapabilities(); if (this.requestedPatientId) this.openRequestedPatient(this.requestedPatientId); }
  onApiLoggedOut(): void { this.patientRequestId++; this.capabilityRequestId++; this.capabilitySubscription?.unsubscribe(); this.apiAuthenticated = false; this.apiRole = ''; this.historicalReadOnly = true; this.patientCreateEnabled = false; this.patientUpdateEnabled = false; this.historicalCountersUpdateEnabled = false; this.packMutationsEnabled = false; this.packPaymentMutationsEnabled = false; this.patientsCreateWithPackEnabled = false; this.patientTreatmentUpdateEnabled = false; this.patientMedicalDocumentsEnabled = false; this.patientPackPaymentCorrectionsEnabled = false; this.rfidCardsEnabled = false; this.patientArchiveEnabled = false; this.patientsLoading = false; this.patientsLoadError = ''; this.patients = []; this.filteredPatients = []; this.totalPatients = 0; this.totalPages = 0; this.tunisCount = this.sousseCount = this.sfaxCount = 0; this.patientSessions = []; this.patientAppointments = []; this.patientPackHistory = []; this.patientPacksLoading = false; this.patientPacksError = ''; this.selectedPatient = null; this.patientHistoryError = ''; this.saveError = ''; this.showFormModal = false; this.showDetailsModal = false; this.initialPackRequestId = null; this.initialPackRetryLocked = false; }

  get canWritePatients(): boolean { return this.apiAuthenticated; }
  get canMutateCurrentPatientForm(): boolean { return this.apiAuthenticated && this.canWritePatients && (this.isEditMode ? this.patientUpdateEnabled : this.patientCreateEnabled); }

  private loadMutationCapabilities(): void {
    const requestId = ++this.capabilityRequestId;
    this.capabilitySubscription?.unsubscribe();
    this.historicalReadOnly = true;
    this.patientCreateEnabled = false;
    this.patientUpdateEnabled = false;
    this.historicalCountersUpdateEnabled = false;
    this.packMutationsEnabled = false;
    this.packPaymentMutationsEnabled = false;
    this.patientsCreateWithPackEnabled = false;
    this.patientTreatmentUpdateEnabled = false;
    this.patientMedicalDocumentsEnabled = false;
    this.patientPackPaymentCorrectionsEnabled = false;
    this.rfidCardsEnabled = false;
    this.patientArchiveEnabled = false;
    this.capabilitySubscription = this.service.getMutationCapabilities().subscribe({
      next: (result: any) => {
        if (requestId !== this.capabilityRequestId || !this.apiAuthenticated || Number(result?.success) !== 1) return;
        const capabilities = result?.capabilities || {};
        this.patientCreateEnabled = capabilities.patientsCreate === true && this.canWritePatients;
        this.patientUpdateEnabled = capabilities.patientsUpdate === true && this.canWritePatients;
        this.patientsCreateWithPackEnabled = capabilities.patientsCreate === true && capabilities.packs === true && this.canWritePatients;
        this.patientTreatmentUpdateEnabled = capabilities.patientsUpdate === true && capabilities.packs === true && this.canWritePatients;
        this.patientMedicalDocumentsEnabled = capabilities.prescriptions === true;
        // V1 publishes packPayments. Respect a separate correction flag when supplied.
        this.patientPackPaymentCorrectionsEnabled = this.patientTreatmentUpdateEnabled
          && capabilities.packPayments === true
          && (capabilities.patientPackPaymentCorrections === undefined || capabilities.patientPackPaymentCorrections === true);
        this.historicalCountersUpdateEnabled = capabilities.patientHistoricalCounters === true;
        if (this.historicalCountersUpdateEnabled) this.loadCounterAnomalies();
        this.historicalReadOnly = !this.patientUpdateEnabled;
        this.packMutationsEnabled = capabilities.packs === true && ['admin', 'manager', 'medical'].includes(this.apiRole);
        this.packPaymentMutationsEnabled = capabilities.packPayments === true && ['admin', 'finance'].includes(this.apiRole);
        this.rfidCardsEnabled = capabilities.rfidCards === true && ['admin', 'manager', 'medical'].includes(this.apiRole);
        this.patientArchiveEnabled = capabilities.patientArchive === true && this.apiRole === 'admin';
        this.syncMutationFormControls();
        this.applyPendingOcrHandoff();
      },
      error: () => {
        if (requestId !== this.capabilityRequestId) return;
        this.historicalReadOnly = true;
        this.patientCreateEnabled = false;
        this.patientUpdateEnabled = false;
        this.historicalCountersUpdateEnabled = false;
        this.packMutationsEnabled = false;
        this.packPaymentMutationsEnabled = false;
        this.rfidCardsEnabled = false;
        this.patientArchiveEnabled = false;
        this.patientsCreateWithPackEnabled = false;
        this.patientTreatmentUpdateEnabled = false;
        this.patientMedicalDocumentsEnabled = false;
        this.patientPackPaymentCorrectionsEnabled = false;
        this.syncMutationFormControls();
      }
    });
  }

  private applyPendingOcrHandoff(): void {
    const pending = this.pendingOcrHandoff;
    if (!pending) return;
    this.pendingOcrHandoff = null;
    if (!this.patientCreateEnabled) { this.popup.notify('Votre session ne permet pas de préparer une nouvelle fiche patient.', 'error', 'Action non autorisée'); return; }
    this.openAddModal();
    this.onOcrApplied({ draft: pending.draft, file: pending.file, selectedFields: pending.selectedFields, attachSourceDocument: pending.attachSourceDocument, patientId: null, doctorId: null });
  }

  private syncMutationFormControls(): void {
    const setEnabled = (name: string, enabled: boolean) => {
      const control = this.patientForm.get(name);
      if (!control) return;
      if (enabled) control.enable({ emitEvent: false });
      else control.disable({ emitEvent: false });
    };
    const canEdit = this.canMutateCurrentPatientForm;
    setEnabled('P_nbs', canEdit && this.historicalCountersUpdateEnabled);
    setEnabled('P_n', canEdit && this.historicalCountersUpdateEnabled);
  }

  get canManageMedicalData(): boolean { return this.apiRole === 'admin' || this.apiRole === 'medical'; }
  get canAccessPatientMedicalRecords(): boolean { return this.apiAuthenticated; }
  get canReadHistoricalCounters(): boolean { return this.canManageMedicalData || this.historicalCountersUpdateEnabled; }
  get canEditVisibleSessionCounters(): boolean {
    return this.canMutateCurrentPatientForm && this.historicalCountersUpdateEnabled;
  }
  private loadCounterAnomalies(): void {
    const requestId = ++this.counterAnomalyRequestId;
    this.counterAnomaliesLoading = true;
    this.counterAnomaliesError = '';
    const rows: any[] = [];
    const readPage = (page: number, totalPages: number): void => {
      this.service.getpatient('', page, 100, '', '').subscribe({
        next: (result: any) => {
          if (requestId !== this.counterAnomalyRequestId || !this.apiAuthenticated || !this.historicalCountersUpdateEnabled) return;
          if (Number(result?.success) !== 1 || !Array.isArray(result?.data)) {
            this.counterAnomaliesError = 'Les anomalies de compteurs ne peuvent pas être chargées.';
            this.counterAnomaliesLoading = false;
            return;
          }
          rows.push(...result.data.filter((p: any) => this.hasCounterAnomaly(p)));
          const last = Number(result.total_pages || totalPages || 1);
          if (page < last) readPage(page + 1, last);
          else { this.counterAnomalies = rows; this.counterAnomaliesLoading = false; }
        },
        error: () => { if (requestId !== this.counterAnomalyRequestId || !this.apiAuthenticated) return; this.counterAnomaliesError = 'Impossible de lire les compteurs historiques.'; this.counterAnomaliesLoading = false; }
      });
    };
    readPage(1, 1);
  }
  hasCounterAnomaly(patient: any): boolean {
    const planned = Number(patient?.P_n), done = Number(patient?.P_nbs);
    return patient?.P_n === null || patient?.P_n === undefined || patient?.P_nbs === null || patient?.P_nbs === undefined
      || !Number.isInteger(planned) || !Number.isInteger(done) || planned < 0 || done < 0 || done > planned;
  }
  openCounterAnomaly(patient: any): void {
    this.showCounterAnomaliesModal = false;
    this.openEditModal(patient);
  }
  openCounterAnomalies(): void { if (!this.counterAnomaliesLoading && this.counterAnomalies.length) this.showCounterAnomaliesModal = true; }
  closeCounterAnomalies(): void { this.showCounterAnomaliesModal = false; }
  get historicalRemaining(): number {
    const assigned = Number(this.patientForm.get('P_n')?.value ?? 0);
    const completed = Number(this.patientForm.get('P_nbs')?.value ?? 0);
    return Math.max(0, assigned - completed);
  }
  get historicalCounterValuesChanged(): boolean {
    return !!this.selectedPatient && (Number(this.patientForm.get('P_n')?.value) !== Number(this.selectedPatient.P_n)
      || Number(this.patientForm.get('P_nbs')?.value) !== Number(this.selectedPatient.P_nbs));
  }
  get treatmentMode(): 'none' | 'single' | 'pack' { return this.treatmentType; }
  selectTreatmentType(mode: 'none' | 'single' | 'pack'): void {
    if (mode === 'single' && this.originalTreatmentType !== 'single') return;
    // Selection and field visibility are local UI state. Saving remains gated
    // separately by the patient and pack mutation capabilities.
    if (this.initialPackRetryLocked) {
      this.treatmentType = mode;
      return;
    }
    this.treatmentDrafts[this.treatmentType] = this.currentTreatmentDraft();
    this.legacyReconciliationMode = false;
    const targetDraft = this.treatmentDrafts[mode];
    if (!this.isEditMode && mode==='pack' && !targetDraft && Number(this.patientForm.get('P_n')?.value)>0) {
      this.patientForm.patchValue({treatment_sessions:Number(this.patientForm.get('P_n')?.value),
        treatment_done:Number(this.patientForm.get('P_nbs')?.value || 0)},{emitEvent:false});
    }
    this.treatmentType = mode;
    this.treatmentTypeTouched = true;
    this.patientForm.patchValue({
      ...(targetDraft || {}),
      treatment_mode: mode,
      treatment_type: mode
    }, { emitEvent: true });
    this.syncMutationFormControls();
  }
  get canReconcileLegacyBalance(): boolean {
    const planned = Number(this.selectedPatient?.P_n);
    const done = Number(this.selectedPatient?.P_nbs);
    return this.isEditMode && !Number(this.patientForm.get('pack_id')?.value || 0)
      && this.canReadPatientFinancial && Number.isInteger(planned) && Number.isInteger(done) && planned > done && done >= 0;
  }
  selectLegacyReconciliation(): void {
    if (!this.canReconcileLegacyBalance) return;
    this.legacyReconciliationMode = true;
    this.patientForm.patchValue({
      treatment_mode: 'pack', treatment_type: 'pack', treatment_name: 'Régularisation historique',
      treatment_sessions: Number(this.selectedPatient.P_n), treatment_done: Number(this.selectedPatient.P_nbs),
      treatment_price: '', treatment_amount_paid: '', treatment_started_on: '', treatment_first_session: '',
      treatment_valid_until: '', treatment_card_uid: ''
    }, { emitEvent: false });
    this.treatmentType = 'pack';
  }
  private currentTreatmentDraft(): Record<string, unknown> {
    const value = this.patientForm.getRawValue();
    return {
      treatment_name: value.treatment_name,
      treatment_sessions: value.treatment_sessions,
      treatment_done: value.treatment_done,
      treatment_price: value.treatment_price,
      treatment_amount_paid: value.treatment_amount_paid,
      treatment_started_on: value.treatment_started_on,
      treatment_first_session: value.treatment_first_session,
      treatment_valid_until: value.treatment_valid_until,
      treatment_card_uid: value.treatment_card_uid
    };
  }
  get treatmentRemaining(): number { return Math.max(0, Number(this.patientForm.get('treatment_sessions')?.value || 0) - Number(this.patientForm.get('treatment_done')?.value || 0)); }
  get dossierPackMismatch(): boolean {
    const row = this.selectedPatient;
    if (!this.isEditMode || this.treatmentLoading || !row?.pack_id || row.P_n == null || row.P_nbs == null
        || row.sessions_total == null || row.sessions_completed == null) return false;
    return Number(row.P_n) < Number(row.sessions_total) || Number(row.P_nbs) < Number(row.sessions_completed)
      || Number(row.P_n) - Number(row.P_nbs) < Number(row.sessions_total) - Number(row.sessions_completed);
  }

  get paymentLockReason(): string {
    if (this.treatmentLoading) return 'Chargement du paiement en cours.';
    if (!this.canCorrectPatientPackPayments || !this.packMutationsEnabled || !this.patientTreatmentUpdateEnabled)
      return 'Votre session ne permet pas de corriger les paiements de ce pack.';
    if (this.selectedPatient?.amount_paid == null || this.selectedPatient.amount_paid === '')
      return 'Montant de référence indisponible. Rechargez le dossier avant de corriger le paiement.';
    return '';
  }

  private parsePaid(value: unknown): number | null {
    const text = String(value ?? '').trim();
    if (!text) return null;
    if (!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[.,]\d{1,3})?(?:\s*DT)?$/i.test(text)) return NaN;
    return Number(text.replace(/DT$/i, '').replace(/\s/g, '').replace(',', '.'));
  }

  get treatmentBalance(): string { const rawPrice=this.patientForm.get('treatment_price')?.value; const rawPaid=this.patientForm.get('treatment_amount_paid')?.value; if(rawPrice===''||rawPrice===null||rawPrice===undefined||rawPaid===''||rawPaid===null||rawPaid===undefined)return 'Indisponible'; const paid=this.parsePaid(rawPaid); return paid !== null && Number.isFinite(paid)?this.formatDinar(Math.max(0,(Math.round(this.treatmentPriceTotal*1000)-Math.round(paid*1000))/1000)):'Indisponible'; }
  get hasEditableDocumentedPack(): boolean { return this.isEditMode && this.patientTreatmentUpdateEnabled && this.selectedPatient?.metadata_available === true && this.selectedPatient?.pack_session_tracking === true && !!this.patientForm.get('pack_id')?.value; }
  get isOtherPathology(): boolean { return this.patientForm.get('pathologyChoice')?.value === this.otherPathologyChoice; }
  get packRemainingPreview(): number { return Math.max(0, Number(this.patientForm.get('pack_sessions_total')?.value || 0) - Number(this.patientForm.get('pack_sessions_completed')?.value || 0)); }
  documentedPackAmountDue(): string { const price = Number(this.patientForm.get('pack_price')?.value); const paid = Number(this.patientForm.get('pack_amount_paid')?.value); return Number.isFinite(price) && Number.isFinite(paid) ? this.formatDinar(Math.max(0, price - paid)) : '—'; }
  pathologyChoiceForTemplate(value: unknown): string { return this.pathologyChoiceFor(value); }
  get filteredPathologyGroups(): Array<{category: string; values: string[]}> {
    const query = String(this.patientForm.get('pathologySearch')?.value || '').trim().toLocaleLowerCase('fr');
    return this.pathologyGroups.map(group => ({ category: group.category, values: group.values.filter(value => !query || value.toLocaleLowerCase('fr').includes(query) || group.category.toLocaleLowerCase('fr').includes(query)) })).filter(group => group.values.length > 0);
  }
  get filteredFilterPathologyGroups(): Array<{category: string; values: string[]}> {
    const query = this.pathologyFilterSearch.trim().toLocaleLowerCase('fr');
    return this.pathologyGroups.map(group => ({ category: group.category, values: group.values.filter(value => !query || value.toLocaleLowerCase('fr').includes(query) || group.category.toLocaleLowerCase('fr').includes(query)) })).filter(group => group.values.length > 0);
  }
  get pathologyChoiceLabel(): string {
    const choice = String(this.patientForm.get('pathologyChoice')?.value || '');
    if (!choice) return 'Sélectionner une pathologie';
    if (choice === this.otherPathologyChoice) return 'Autre';
    if (choice === this.legacyPathologyChoice) return String(this.selectedPatient?.P_c || 'Ancienne valeur');
    return choice;
  }
  get pathologyFilterLabel(): string { return this.pathologyFilter || 'Toutes les pathologies'; }
  togglePathologyDropdown(): void {
    this.pathologyDropdownOpen = !this.pathologyDropdownOpen;
    this.pathologyFilterDropdownOpen = false;
    if (this.pathologyDropdownOpen) this.patientForm.get('pathologySearch')?.setValue('', {emitEvent:false});
  }
  togglePathologyFilterDropdown(): void {
    this.pathologyFilterDropdownOpen = !this.pathologyFilterDropdownOpen;
    this.pathologyDropdownOpen = false;
    if (this.pathologyFilterDropdownOpen) this.pathologyFilterSearch = '';
  }
  selectFormPathology(value: string): void {
    this.patientForm.get('pathologyChoice')?.setValue(value);
    this.onPathologyChoiceChanged(value);
    this.pathologyDropdownOpen = false;
  }
  selectPathologyFilter(value: string): void {
    this.pathologyFilter = value;
    this.pathologyFilterDropdownOpen = false;
    this.applyFilters();
  }
  @HostListener('document:click', ['$event'])
  closePathologyDropdownsFromOutside(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.pathology-dropdown')) this.closePathologyDropdowns();
  }
  @HostListener('document:keydown.escape')
  closePathologyDropdownsOnEscape(): void { this.closePathologyDropdowns(); }
  private closePathologyDropdowns(): void { this.pathologyDropdownOpen = false; this.pathologyFilterDropdownOpen = false; }
  onPathologyChoiceChanged(value: string): void {
    if (value === this.otherPathologyChoice) this.patientForm.patchValue({ P_c: '', P_c_other: '' }, { emitEvent: false });
    else if (value !== this.legacyPathologyChoice) this.patientForm.patchValue({ P_c: value || '', P_c_other: '' }, { emitEvent: false });
  }
  get hasPackPaymentAccess(): boolean { return this.packPaymentMutationsEnabled; }
  get canCorrectPatientPackPayments(): boolean { return this.patientPackPaymentCorrectionsEnabled && this.hasPackPaymentAccess; }
  get canReadPatientFinancial(): boolean { return this.packPaymentMutationsEnabled; }
  get treatmentPriceTotal(): number { const price=Number(this.patientForm.get('treatment_price')?.value||0); const sessions=Number(this.patientForm.get('treatment_sessions')?.value||0); return this.treatmentMode==='single'?price*sessions:price; }
  private localDateInput(): string {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  private pathologyChoiceFor(value: unknown): string {
    const pathology = String(value || '');
    return !pathology ? '' : PATIENT_PATHOLOGY_OPTIONS.includes(pathology) ? pathology : this.legacyPathologyChoice;
  }

  get packProgressPercent(): number | null {
    const patient = this.selectedPatient;
    const quota = Number(patient?.sessions_added);
    const done = Number(patient?.done_sessions);
    const remaining = Number(patient?.remaining_sessions);
    if (patient?.metadata_available !== true || patient?.session_counters_reconciled !== true
      || !Number.isInteger(quota) || quota <= 0 || !Number.isInteger(done) || done < 0
      || !Number.isInteger(remaining) || remaining < 0 || done + remaining !== quota) return null;
    return Math.max(0, Math.min(100, Math.round((done / quota) * 100)));
  }

  formatDinar(value: unknown): string {
    if (value === null || value === undefined || value === '') return 'Indisponible';
    const amount = Number(value);
    if (!Number.isFinite(amount)) return 'Indisponible';
    return `${new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(amount)} DT`;
  }

  packBalance(pack: any): string {
    if (pack?.pack_price === null || pack?.pack_price === undefined || pack?.amount_paid === null || pack?.amount_paid === undefined) {
      return 'Indisponible';
    }
    const price = Number(pack.pack_price);
    const paid = Number(pack.amount_paid);
    return Number.isFinite(price) && Number.isFinite(paid)
      ? this.formatDinar(Math.max(0, price - paid))
      : 'Indisponible';
  }

  loadPatients(): void {
    const requestId = ++this.patientRequestId;
    this.patientsLoading = true;
    this.patientsLoadError = '';
    this.service.getpatient(this.centerFilter, this.currentPage, this.pageSize, this.searchText, this.canManageMedicalData ? this.pathologyFilter : '').subscribe({
      next: (result: any) => {
        if (requestId !== this.patientRequestId) return;
        const rows = Array.isArray(result?.data)
          ? result.data
          : Array.isArray(result) ? result : null;
        if (Number(result?.success) === 0 || !rows) {
          this.patients = [];
          this.filteredPatients = [];
          this.patientsLoading = false;
          this.patientsLoadError = 'La réponse de l’API patients est invalide. Vérifiez le service local et son format JSON.';
          return;
        }

        this.patients = [...rows].sort(
          (a: any, b: any) => Number(b.P_id) - Number(a.P_id)
        );
        this.patientsLoading = false;
        this.totalPatients = Number(result?.total ?? rows.length);
        this.currentPage = Number(result?.page ?? this.currentPage);
        this.pageSize = Number(result?.per_page ?? this.pageSize);
        this.totalPages = Number(result?.total_pages ?? Math.ceil(this.totalPatients / this.pageSize));
        this.tunisCount = Number(result?.center_counts?.Tunis ?? 0);
        this.sousseCount = Number(result?.center_counts?.Sousse ?? 0);
        this.sfaxCount = Number(result?.center_counts?.Sfax ?? 0);

        // Dev packs use a separate database and independent IDs. Never join them
        // to historical patients by numeric ID.
        this.filteredPatients = [...this.patients];
      },
      error: (error: any) => {
        if (requestId !== this.patientRequestId) return;
        this.patients = [];
        this.filteredPatients = [];
        this.tunisCount = this.sousseCount = this.sfaxCount = 0;
        this.patientsLoading = false;
        this.patientsLoadError = error?.status === 0
          ? 'Impossible de joindre le service de données. Vérifiez que l’API est disponible et que l’origine est autorisée.'
          : error?.status === 200
          ? 'Le service patients a répondu, mais son contenu n’est pas un JSON lisible.'
          : `Le chargement des patients a échoué (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  loadNotifications(): void {
    this.service.getpinterface().subscribe((result: any) => {
      this.am = (result?.data || result || []).length;
    });
  }

 updateCounts(): void {
  // Center counts are supplied by SQL for the complete authorized set.
}

  formatHeaderDate(): string {
    return this.todayDate.toLocaleDateString('fr-FR', {
      weekday: 'short',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  applyFilters(): void {
    this.currentPage = 1;
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.apiAuthenticated) this.searchTimer = setTimeout(() => this.loadPatients(), 250);
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage) return;
    this.currentPage = page;
    this.loadPatients();
  }

  changePageSize(value: number): void {
    if (![20, 50, 100].includes(value)) return;
    this.pageSize = value;
    this.currentPage = 1;
    this.loadPatients();
  }

  resetFilters(): void {
    this.searchText = '';
    this.pathologyFilter = '';
    this.pathologyFilterSearch = '';
    this.closePathologyDropdowns();
    this.centerFilter = this.centerContext.setSelectedCentre('');
    this.applyFilters();
  }

  onCenterFilterChange(value: string): void {
    this.centerFilter = this.centerContext.setSelectedCentre(value);
    this.currentPage = 1;
    this.loadPatients();
  }

  openAddModal(): void {
    if (!this.patientCreateEnabled || !this.canWritePatients) return;
    this.isEditMode = false;
    this.legacyReconciliationMode = false;
    this.existingTreatmentRequestId = null;
    this.existingPaymentRequestId = null;
    this.prescriptionsPendingArchive = [];
    this.originalTreatmentType = 'none';
    this.treatmentTypeTouched = false;
    this.treatmentDrafts = {};
    this.selectedPatient = null;
    this.patientPrescriber = null;
    this.prescriptionEntries = [{doctor_name:'',doctor_specialty:'',doctor_phone:'',doctor_establishment:'',prescription_date:'',notes:'',pendingFiles:[]}];
    this.pendingPrescriptionFiles = [];

    this.patientForm.reset({
      P_id: null,
      P_nom: '',
      P_prenom: '',
      P_tel: '',
      P_email: '',
      P_region: '',
      P_c: '',
      pathologyChoice: '', pathologySearch: '', P_c_other: '',
      P_sexe: '',
      source_marketing: '',
      P_notes: '',
      P_nbs: 0,
      P_n: 0,
    });
    this.patientForm.patchValue({ treatment_mode:'none', treatment_type:'none', treatment_sessions:1, treatment_done:0, treatment_price:'', treatment_amount_paid:'0', treatment_started_on:this.localDateInput(), treatment_first_session:'', treatment_valid_until:'', treatment_card_uid:'', physician_name:'', physician_specialty:'', physician_phone:'', physician_prescribed_on:'', physician_facility:'' }, {emitEvent:false});
    this.treatmentType = 'none';
    this.initialPackRequestId = null;
    this.initialPackRetryLocked = false;
    this.syncMutationFormControls();

    this.showFormModal = true;
  }

  openEditModal(patient: any): void {
    if (!this.patientUpdateEnabled || !this.canWritePatients) return;
    this.isEditMode = true;
    this.legacyReconciliationMode = false;
    this.existingTreatmentRequestId = null;
    this.selectedPatient = patient;
    this.existingPaymentRequestId = null;
    this.prescriptionsPendingArchive = [];
    this.originalTreatmentType = patient?.pack_id
      ? (patient?.treatment_type === 'single' ? 'single' : 'pack')
      : 'none';
    this.treatmentTypeTouched = false;
    this.treatmentDrafts = {};
    this.initialPackRequestId = null;
    this.initialPackRetryLocked = false;

    this.patientForm.patchValue({
      P_id: patient.P_id,
      P_nom: patient.P_nom || '',
      P_prenom: patient.P_prenom || '',
      P_tel: patient.P_tel || '',
      P_email: patient.P_email || '',
      P_region: patient.P_region || '',
      P_c: patient.P_c || '',
      pathologyChoice: this.pathologyChoiceFor(patient.P_c), pathologySearch: '', P_c_other: '',
      P_sexe: patient.P_sexe || '',
      source_marketing: patient.source_marketing || '',
      P_notes: patient.P_notes || '',
      P_nbs: patient.P_nbs ?? 0,
      P_n: patient.P_n ?? 0,
      pack_id: patient.pack_id ?? null, pack_name: patient.display_pack_name || patient.pack_name || '',
      pack_sessions_total: patient.sessions_added ?? null, pack_sessions_completed: patient.done_sessions ?? null,
      pack_price: patient.pack_price ?? '', pack_amount_paid: patient.amount_paid ?? '',
      pack_started_on: patient.started_on || '', pack_valid_until: patient.valid_until || '',
      pack_base_sessions_total: patient.sessions_added ?? null, pack_base_sessions_completed: patient.done_sessions ?? null,
    });
    this.patientForm.patchValue({ treatment_mode:this.originalTreatmentType, treatment_type:this.originalTreatmentType, treatment_sessions:1, treatment_done:0, treatment_price:'', treatment_amount_paid:'0', treatment_started_on:'', treatment_first_session:'', treatment_valid_until:'', treatment_card_uid:'', physician_name:'', physician_specialty:'', physician_phone:'', physician_prescribed_on:'', physician_facility:'' }, {emitEvent:false});
    this.treatmentType = this.originalTreatmentType;
    if (this.canManageMedicalData) {
      this.patientForm.get('P_c')?.enable();
      this.patientForm.get('P_notes')?.enable();
    } else {
      this.patientForm.get('P_c')?.disable();
      this.patientForm.get('P_notes')?.disable();
    }
    this.syncMutationFormControls();

    this.showFormModal = true;
    this.treatmentLoading = true;
    this.service.getPatientPacks(Number(patient.P_id), String(patient.P_region || ''), {treatment_type:'all'}).subscribe({
      next: (result: any) => {
        this.treatmentLoading = false;
        if (!this.showFormModal || !this.isEditMode || Number(this.patientForm.get('P_id')?.value) !== Number(patient.P_id)) return;
        const pack = (result?.data || []).find((row: any) => Number(row.patient_id) === Number(patient.P_id) && row.metadata_available === true && row.status !== 'Historique');
        if (pack) { this.patchTreatmentFromPack(pack); this.patientForm.get('pack_base_sessions_total')?.setValue(Number(pack.sessions_total ?? pack.sessions_added ?? 0),{emitEvent:false}); this.patientForm.get('pack_base_sessions_completed')?.setValue(Number(pack.sessions_completed ?? pack.done_sessions ?? 0),{emitEvent:false}); }
        else {
          const legacy = (result?.legacy_balances || []).find((row: any) => Number(row.patient_id) === Number(patient.P_id));
          if (legacy) {
            this.selectedPatient = {...this.selectedPatient, P_n:Number(legacy.planned_sessions), P_nbs:Number(legacy.done_sessions), P_pt:patient.P_pt ?? this.selectedPatient?.P_pt};
            this.patientForm.patchValue({P_n:Number(legacy.planned_sessions),P_nbs:Number(legacy.done_sessions)}, {emitEvent:false});
          }
          if (!this.treatmentTypeTouched && !this.patientForm.get('pack_id')?.value) this.treatmentType = this.originalTreatmentType = 'none';
          this.patientForm.patchValue({treatment_mode:this.treatmentType,treatment_type:this.treatmentType},{emitEvent:false});
        }
      }, error: () => {
        this.treatmentLoading = false;
        if (!this.treatmentTypeTouched) this.treatmentType = this.originalTreatmentType;
      }
    });
    this.patientPrescriber=null;
    if(this.canAccessPatientMedicalRecords)this.loadMedicalRecordLists(Number(patient.P_id));
  }

  private savePrescriberIfProvided(patientId:number, done:()=>void): void {
    if(!this.patientMedicalDocumentsEnabled) { done(); return; }
    const sourceEntries=this.prescriptionEntries.filter((entry:any)=>!entry.pendingArchive && (['doctor_name','doctor_specialty','doctor_phone','doctor_establishment','prescription_date','notes'].some((key:string)=>String(entry[key]||'').trim())||(entry.pendingFiles?.length>0)||entry.prescription_id));
    const entries=this.uniqueMedicalRecordRows(sourceEntries);
    const archiveAt=(index:number):void=>{
      if(index>=this.prescriptionsPendingArchive.length){if(this.isEditMode)this.loadMedicalRecordLists(patientId);done();return;}
      const entry=this.prescriptionsPendingArchive[index];
      const group=[entry,...(entry.duplicateEntries||[])].filter((row:any)=>Number(row.prescription_id)>0);
      const archiveGroupAt=(groupIndex:number):void=>{
        if(groupIndex>=group.length){archiveAt(index+1);return;}
        this.service.updatePatientPrescriptions('archive',{patient_id:patientId,prescription_id:Number(group[groupIndex].prescription_id)}).subscribe({
          next:(r:any)=>{if(Number(r?.success)!==1){this.savingPatient=false;this.saveError=r?.message||'Impossible d’archiver cette ordonnance.';return;}archiveGroupAt(groupIndex+1);},
          error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Impossible d’archiver cette ordonnance.';}
        });
      };
      archiveGroupAt(0);
    };
    const saveAt=(index:number):void=>{
      if(index>=entries.length){archiveAt(0);return;}
      const entry=entries[index];
      const confirmedCandidate=!!entry.doctor_link_confirmed;
      const doctorId=confirmedCandidate?Number(entry.prescriber_link_candidate_id||entry.prescriber_doctor_id)||null:(entry.prescriber_link_cleared?null:Number(entry.prescriber_doctor_id_original||entry.prescriber_doctor_id)||null);
      const doctorLinkConfirmed=confirmedCandidate?!!doctorId:!!doctorId&&!!(entry.doctor_link_confirmed_at||entry.prescriber_doctor_id_original);
      const values={register_doctor: !doctorId && !!entry.doctor_name?.trim() && (!entry.prescription_id || !!entry.registerDoctor),patient_id:patientId,doctor_name:entry.doctor_name||'',doctor_specialty:entry.doctor_specialty||'',doctor_phone:entry.doctor_phone||'',doctor_establishment:entry.doctor_establishment||'',prescription_date:entry.prescription_date||'',notes:entry.notes||'',prescriber_doctor_id:doctorLinkConfirmed?doctorId:null,doctor_link_confirmed:doctorLinkConfirmed};
      const prescriptionId=Number(entry.prescription_id||0);
      const save=prescriptionId?this.service.updatePatientPrescriptions('update',{...values,prescription_id:prescriptionId}):this.service.updatePatientPrescriptions('create',values);
      save.subscribe({next:(r:any)=>{
        if(Number(r?.success)!==1){this.savingPatient=false;this.saveError=r?.message||'Les informations du médecin n’ont pas été enregistrées.';return;}
        const savedId=Number(r?.prescription_id||r?.id||r?.data?.prescription_id||r?.data?.id||prescriptionId);
        if(r.prescriber_doctor_id){values.prescriber_doctor_id=Number(r.prescriber_doctor_id);values.doctor_link_confirmed=true;}
        entry.prescription_id=savedId||entry.prescription_id;
        entry.prescriber_doctor_id=values.prescriber_doctor_id;
        entry.prescriber_doctor_id_original=values.prescriber_doctor_id;
        entry.prescriber_link_candidate_id=values.prescriber_doctor_id;
        entry.doctor_link_confirmed=values.doctor_link_confirmed;
        entry.doctor_link_confirmed_at=values.doctor_link_confirmed?new Date().toISOString():null;
        entry.prescriber_link_cleared=false;
        if(entry.prescription_id){const savedSignature=this.medicalRecordSignature(entry);for(const original of this.prescriptionEntries){if(!Number(original.prescription_id)&&savedSignature&&this.medicalRecordSignature(original)===savedSignature)original.prescription_id=entry.prescription_id;}}
        this.patientPrescriber=entry;
        const duplicateRows=(entry.duplicateEntries||[]).filter((duplicate:any)=>Number(duplicate.prescription_id)>0);
        const updateDuplicatesAt=(duplicateIndex:number,afterDuplicates:()=>void):void=>{
          if(duplicateIndex>=duplicateRows.length){afterDuplicates();return;}
          this.service.updatePatientPrescriptions('update',{...values,prescription_id:Number(duplicateRows[duplicateIndex].prescription_id)}).subscribe({
            next:(duplicateResult:any)=>{if(Number(duplicateResult?.success)!==1){this.savingPatient=false;this.saveError=duplicateResult?.message||'Impossible de synchroniser les informations médicales identiques.';return;}updateDuplicatesAt(duplicateIndex+1,afterDuplicates);},
            error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Impossible de synchroniser les informations médicales identiques.';}
          });
        };
        const files:File[]=entry.pendingFiles||[];entry.pendingFiles=[];
        const uploadAt=(fileIndex:number):void=>{if(fileIndex>=files.length){saveAt(index+1);return;}this.service.uploadPatientPrescription(patientId,files[fileIndex],entry.prescription_id).subscribe({next:(upload:any)=>{if(Number(upload?.success)!==1){this.savingPatient=false;this.saveError=upload?.message||'Une ordonnance n’a pas pu être importée.';return;}uploadAt(fileIndex+1);},error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Une ordonnance n’a pas pu être importée.';}});};
        updateDuplicatesAt(0,()=>uploadAt(0));
      },error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Les informations du médecin n’ont pas été enregistrées.';}});
    };
    saveAt(0);
  }

  addPrescriptionEntry():void{this.prescriptionEntries.push({doctor_name:'',doctor_specialty:'',doctor_phone:'',doctor_establishment:'',prescription_date:'',notes:'',prescriber_doctor_id_original:null,prescriber_link_candidate_id:null,pendingFiles:[]});}
  searchDoctors(entry:any, value:string):void {
    entry.registerDoctor=true;
    this.changePrescriberCandidate(entry,null);
    const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
    const q=normalize(value || '');
    const centre=this.patientForm.get('P_region')?.value;
    const version=entry.searchVersion=(entry.searchVersion||0)+1;
    entry.matches=null;
    if(!q || !centre) return;
    clearTimeout(entry.searchTimer);
    entry.searchTimer=setTimeout(()=>this.service.getReferringDoctors('',centre).subscribe({
      next:(response:any)=>{
        if(version!==entry.searchVersion || centre!==this.patientForm.get('P_region')?.value) return;
        const rows=response.data || response.items || [];
        entry.matches=rows.filter((d:any)=>d.status==='active' && d.centre===centre &&
          normalize(d.first_name+' '+d.last_name).includes(q)).slice(0,10);
      },error:()=>{if(version===entry.searchVersion) this.saveError='Annuaire indisponible.';}
    }),200);
  }

  chooseDoctor(entry:any,d:any):void {
    entry.searchVersion=(entry.searchVersion||0)+1;
    if (!this.ocrDoctorCandidates.some(row=>Number(row.id)===Number(d.id))) this.ocrDoctorCandidates=[...this.ocrDoctorCandidates,d];
    Object.assign(entry,{doctor_name:d.first_name+' '+d.last_name,doctor_specialty:d.specialty,
      doctor_phone:d.phone,doctor_establishment:d.establishment,matches:null,registerDoctor:false,
      prescriber_link_candidate_id:Number(d.id),prescriber_link_cleared:false,doctor_link_confirmed:true});
  }

  changePrescriberCandidate(entry:any,value:any):void{entry.prescriber_link_candidate_id=value?Number(value):null;entry.prescriber_link_cleared=!value;entry.doctor_link_confirmed=false;}
  setPrescriberLinkConfirmation(entry:any,confirmed:boolean):void{entry.doctor_link_confirmed=confirmed;if(confirmed)entry.prescriber_link_cleared=false;else if(entry.prescriber_doctor_id_original)entry.prescriber_link_cleared=true;}
  removePrescriptionEntry(index:number):void{const entry=this.prescriptionEntries[index];if(!entry)return;const hasSavedRecord=Number(entry.prescription_id)>0||(entry.duplicateEntries||[]).some((row:any)=>Number(row.prescription_id)>0);if(hasSavedRecord&&!this.prescriptionsPendingArchive.includes(entry))this.prescriptionsPendingArchive.push(entry);this.prescriptionEntries.splice(index,1);}
  restorePrescriptionEntry(index:number):void{const [entry]=this.prescriptionsPendingArchive.splice(index,1);if(entry)this.prescriptionEntries.push(entry);}
  removeNewPrescriptionEntry(index:number):void{this.removePrescriptionEntry(index);}
  private medicalRecordSignature(row:any):string {
    const fields=['doctor_name','doctor_specialty','doctor_phone','doctor_establishment','prescription_date','notes','prescriber_doctor_id','doctor_link_confirmed_at'];
    const normalized=fields.map(key=>String(row?.[key]||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleLowerCase());
    if(!normalized.some(Boolean))return '';
    return normalized.join('\u001f');
  }
  private uniqueMedicalRecordRows(rows:any[]):any[] {
    const unique:any[]=[];const byId=new Map<number,any>();const bySignature=new Map<string,any>();
    for(const source of rows){
      const id=Number(source?.prescription_id||source?.id||0)||null;
      const row={...source,prescription_id:id,pendingFiles:Array.isArray(source?.pendingFiles)?source.pendingFiles:[],duplicateEntries:Array.isArray(source?.duplicateEntries)?source.duplicateEntries:[]};
      const signature=this.medicalRecordSignature(row);
      const previous=(id?byId.get(id):undefined)||(signature?bySignature.get(signature):undefined);
      if(previous){
        if(id&&Number(previous.prescription_id)!==id){previous.duplicateEntries=[...(previous.duplicateEntries||[]),row,...(row.duplicateEntries||[])];byId.set(id,previous);}
        previous.pendingFiles=[...(previous.pendingFiles||[]),...(row.pendingFiles||[])];
        continue;
      }
      unique.push(row);if(id)byId.set(id,row);if(signature)bySignature.set(signature,row);
    }
    return unique;
  }
  selectPrescriptionFiles(entry:any,files:FileList|null):void{if(!files)return;const selected=Array.from(files);const allowed=new Set(['application/pdf','image/jpeg','image/png']);const invalid=selected.find(file=>file.size>10*1024*1024||!allowed.has(file.type));if(invalid){this.saveError='Chaque ordonnance doit être un PDF, JPEG ou PNG de 10 Mo maximum.';return;}this.saveError='';entry.pendingFiles=[...(entry.pendingFiles||[]),...selected];}
  treatmentPriceTotalLabel():string{return this.formatDinar(this.treatmentPriceTotal);}

  private loadMedicalRecordLists(patientId:number): void {
    if(!this.canAccessPatientMedicalRecords){this.patientPrescriber=null;this.patientDoctors=[];this.patientPrescriptions=[];this.prescriptionEntries=[];this.patientPrescriptionsError='';return;}
    this.service.getPatientMedicalRecord(patientId).subscribe({next:(r:any)=>{const payload=r?.data&&!Array.isArray(r.data)&&typeof r.data==='object'?r.data:r;const records=Array.isArray(payload?.prescriptions)?payload.prescriptions:Array.isArray(r?.data)?r.data:[];this.patientPrescriptions=records;const doctorRows=Array.isArray(payload?.doctors)?payload.doctors:records.filter((row:any)=>row.doctor_name||row.doctor_specialty);const doctorKeys=new Set<string>();this.patientDoctors=doctorRows.filter((doctor:any)=>{const key=['doctor_name','doctor_specialty','doctor_phone','doctor_establishment'].map((field:string)=>String(doctor?.[field]||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleLowerCase()).join('\u001f');if(doctorKeys.has(key))return false;doctorKeys.add(key);return true;});const doctors=doctorRows;const merged=records.length?records.map((row:any)=>({...doctors.find((doctor:any)=>Number(doctor.prescription_id||doctor.id)===Number(row.prescription_id||row.id)),...row,prescription_id:Number(row.prescription_id||row.id||0)||null,pendingFiles:[]})):doctors.map((doctor:any)=>({...doctor,prescription_id:Number(doctor.prescription_id||doctor.id||0)||null,pendingFiles:[]}));this.prescriptionEntries=merged.length?this.uniqueMedicalRecordRows(merged):[{doctor_name:'',doctor_specialty:'',doctor_phone:'',doctor_establishment:'',prescription_date:'',notes:'',pendingFiles:[]}];this.prescriptionEntries.forEach((entry:any)=>{entry.prescriber_doctor_id_original=Number(entry.prescriber_doctor_id||0)||null;entry.prescriber_link_candidate_id=entry.prescriber_doctor_id_original;});this.patientPrescriber=this.patientDoctors[0]||records[0]||null;this.patientPrescriptionsError='';this.loadPrescriberCandidates(String(this.selectedPatient?.P_region||''));},error:(e:any)=>{this.patientDoctors=[];this.patientPrescriptions=[];this.patientPrescriptionsError=e?.error?.message||'Ordonnances non accessibles avec cette session.';}});
  }

  async uploadPrescriptions(files:FileList|null, prescriptionId?:number): Promise<void> {
    if(!files?.length||!this.selectedPatient||this.prescriptionUploading)return;
    this.prescriptionUploading=true;
    const selected=Array.from(files);
    for(const file of selected){
      try { await new Promise<void>((resolve,reject)=>this.service.uploadPatientPrescription(Number(this.selectedPatient.P_id),file,prescriptionId).subscribe({next:(r:any)=>Number(r?.success)===1?resolve():reject(new Error(r?.message||'Import refusé')),error:reject})); }
      catch(e:any){this.patientPrescriptionsError=e?.error?.message||e?.message||'Échec de l’import de l’ordonnance.';break;}
      if(prescriptionId)break;
    }
    this.prescriptionUploading=false; this.loadMedicalRecordLists(Number(this.selectedPatient.P_id));
  }

  private downloadPrescriptionBlob(blob:Blob,name:string,preview=false):void {
    const url=URL.createObjectURL(blob);
    if(preview){const opened=window.open('about:blank','_blank');if(opened){opened.opener=null;opened.location.href=url;}else{const link=window.document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.click();}setTimeout(()=>URL.revokeObjectURL(url),60000);return;}
    const a=window.document.createElement('a');a.href=url;a.download=name||'ordonnance';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  downloadPrescription(document:any):void {
    const patientId=Number(this.selectedPatient?.P_id); if(!patientId)return;
    this.service.downloadPatientPrescription(Number(document.file_id||document.id)).subscribe({next:(blob:Blob)=>this.downloadPrescriptionBlob(blob,document.original_name||document.file_name||'ordonnance'),error:()=>{this.patientPrescriptionsError='Téléchargement non autorisé ou document indisponible.';}});
  }
  viewPrescription(item:any):void {if(!this.selectedPatient)return;this.service.downloadPatientPrescription(Number(item.file_id||item.id)).subscribe({next:(blob:Blob)=>this.downloadPrescriptionBlob(blob,item.original_name||item.file_name||'ordonnance',true),error:()=>{this.patientPrescriptionsError='Aperçu non autorisé ou document indisponible.';}}); }

  async removePrescription(prescription:any,file?:any):Promise<void>{
    const subject=file?'le fichier « '+(file.original_name||file.file_name||'ordonnance')+' »':'l’ordonnance';
    if(!this.selectedPatient||!await this.popup.confirm(`Archiver ${subject} ? L’action sera conservée dans le journal d’audit.`,'Archiver l’ordonnance','Archiver'))return;
    const fileId=Number(file?.file_id||file?.id||0);const prescriptionId=Number(prescription?.prescription_id||prescription?.id||0);
    const action=fileId?'archive_file':'archive';const values=fileId?{patient_id:Number(this.selectedPatient.P_id),prescription_id:prescriptionId,file_id:fileId}:{patient_id:Number(this.selectedPatient.P_id),prescription_id:prescriptionId};
    this.service.updatePatientPrescriptions(action,values).subscribe({next:(r:any)=>{if(Number(r?.success)===1)this.loadMedicalRecordLists(Number(this.selectedPatient.P_id));else this.patientPrescriptionsError=r?.message||'Suppression refusée.';},error:(e:any)=>{this.patientPrescriptionsError=e?.error?.message||'Suppression refusée.';}});
  }

  private patchTreatmentFromPack(pack: any): void {
    const dossierCounters = { P_n: this.selectedPatient?.P_n, P_nbs: this.selectedPatient?.P_nbs };
    this.selectedPatient = { ...this.selectedPatient, ...pack, ...dossierCounters };
    const type = pack.treatment_type === 'single' ? 'single' : 'pack';
    this.originalTreatmentType = type;
    if (!this.treatmentTypeTouched) this.treatmentType = type;
    this.patientForm.get('treatment_amount_paid')?.markAsPristine();
    this.patientForm.patchValue({ treatment_mode:this.treatmentType, treatment_type:this.treatmentType, treatment_name:pack.pack_name || '', treatment_sessions:Number(pack.sessions_total ?? pack.sessions_added ?? 1), treatment_done:Number(pack.sessions_completed ?? pack.done_sessions ?? 0), treatment_price:type==='single' && Number(pack.sessions_total)>0 ? Number(pack.pack_price || 0)/Number(pack.sessions_total) : (pack.pack_price ?? ''), treatment_amount_paid:pack.amount_paid == null ? '' : String(pack.amount_paid).replace('.', ','), treatment_started_on:pack.started_on || '', treatment_first_session:pack.first_session_planned_at ? String(pack.first_session_planned_at).replace(' ','T').slice(0,16) : '', treatment_valid_until:pack.valid_until || '', treatment_card_uid:pack.card_uid || '', pack_id:pack.pack_id, pack_base_sessions_total:Number(pack.sessions_total ?? pack.sessions_added ?? 0), pack_base_sessions_completed:Number(pack.sessions_completed ?? pack.done_sessions ?? 0) },{emitEvent:false});
    this.treatmentDrafts[type] = this.currentTreatmentDraft();
  }

  closeFormModal(): void {
    this.showFormModal = false;
    this.savingPatient = false;
    this.saveError = '';
    this.initialPackRequestId = null;
    this.initialPackRetryLocked = false;
    this.patientForm.get('P_c')?.enable();
    this.patientForm.get('P_notes')?.enable();
  }

  openDetailsModal(patient: Patient): void {
    this.selectedPatient = patient;
    this.patientHistoryLoading = true;
    this.patientHistoryError = '';
    this.patientPacksLoading = true;
    this.patientPacksError = '';
    this.patientSessions = [];
    this.patientAppointments = [];
    this.patientPackHistory = [];
    this.legacyPatientBalance = null;
    this.showDetailsModal = true;
    this.patientPrescriptions=[]; this.patientPrescriptionsError=''; this.patientPrescriber=null; this.patientDoctors=[];
    this.loadMedicalRecordLists(Number((patient as any).P_id));
    const patientId = Number((patient as any).P_id);
    this.service.getPatientHistory(patientId).subscribe({
      next: (result: any) => {
        this.patientHistoryLoading = false;
        this.patientSessions = Array.isArray(result?.sessions) ? result.sessions : [];
        this.patientAppointments = Array.isArray(result?.appointments) ? result.appointments : [];
        if (result?.success !== 1) this.patientHistoryError = result?.message || 'Historique non disponible.';
      },
      error: (error: any) => {
        this.patientHistoryLoading = false;
        this.patientHistoryError = error?.error?.message || 'Historique clinique non disponible pour cette session.';
      }
    });
    this.service.getPatientPacks(patientId, String((patient as any).P_region || ''), {treatment_type:'all'}).subscribe({
      next: (result: any) => {
        this.patientPacksLoading = false;
        if (Number(result?.success) !== 1 || !Array.isArray(result?.data)) {
          this.patientPackHistory = [];
          this.patientPacksError = result?.message || 'Historique des packs indisponible.';
          return;
        }
      this.patientPackHistory = result.data.filter((pack: any) => Number(pack.patient_id) === patientId && pack.metadata_available === true);
        this.legacyPatientBalance = Array.isArray(result?.legacy_balances)
          ? result.legacy_balances.find((balance: any) => Number(balance.patient_id) === patientId) || null
          : null;
        const current = this.patientPackHistory.find((pack: any) => pack.status !== 'Historique');
        if (current && this.selectedPatient && Number(this.selectedPatient.P_id) === patientId) {
          this.selectedPatient = {
            ...this.selectedPatient,
            pack_id: current.pack_id,
            treatment_type: current.treatment_type,
            sessions_total: current.sessions_total ?? current.sessions_added,
            sessions_completed: current.sessions_completed ?? current.done_sessions,
            pack_name: current.pack_name,
            display_pack_name: current.display_pack_name,
            record_origin: current.record_origin,
            metadata_available: current.metadata_available,
            session_counters_reconciled: current.session_counters_reconciled,
            sessions_added: current.sessions_added,
            done_sessions: current.done_sessions,
            pack_price: current.pack_price,
            amount_paid: current.amount_paid,
            payment_ledger_total: current.payment_ledger_total,
            payments: current.payments,
            started_on: current.started_on,
            first_session_planned_at: current.first_session_planned_at,
            first_session_completed_at: current.first_session_completed_at,
            valid_until: current.valid_until,
            remaining_sessions: current.remaining_sessions,
            card_uid: current.card_uid,
            next_appointment_at: current.next_appointment_at,
            status: current.status
          };
        } else if (this.legacyPatientBalance && this.selectedPatient && Number(this.selectedPatient.P_id) === patientId) {
          const balance = this.legacyPatientBalance;
          this.selectedPatient = {
            ...this.selectedPatient,
            record_origin: 'legacy_counters',
            metadata_available: false,
            session_counters_reconciled: false,
            sessions_added: Number(balance.planned_sessions),
            planned_sessions: Number(balance.planned_sessions),
            done_sessions: Number(balance.done_sessions),
            remaining_sessions: Number(balance.remaining_sessions),
            pack_id: null,
            pack_name: null,
            pack_price: null,
            amount_paid: null,
            started_on: null,
            valid_until: null,
            status: balance.status,
            card_uid: balance.card_uid || this.selectedPatient.card_uid
          };
        }
      },
      error: (error: any) => {
        this.patientPacksLoading = false;
        this.patientPackHistory = [];
        this.patientPacksError = error?.status === 403
          ? 'Votre rôle ne permet pas de consulter les packs de ce patient.'
          : error?.error?.message || 'Historique des packs indisponible.';
      }
    });
  }

  private openRequestedPatient(patientId: number): void {
    if (!this.apiAuthenticated || this.showDetailsModal && Number(this.selectedPatient?.P_id) === patientId) return;
    this.service.getSignlePatient(patientId).subscribe({
      next: (response: any) => {
        const patient = response?.data && !Array.isArray(response.data)
          ? response.data
          : Array.isArray(response?.data) ? response.data[0] : Array.isArray(response) ? response[0] : null;
        if (Number(response?.success) !== 1 || !patient || Number(patient.P_id) !== patientId) {
          this.patientsLoadError = response?.message || 'Le dossier patient demandé est indisponible.';
          return;
        }
        this.openDetailsModal(patient as Patient);
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { patient_id: null },
          queryParamsHandling: 'merge',
          replaceUrl: true
        });
      },
      error: (error: any) => {
        this.patientsLoadError = error?.error?.message || 'Impossible de charger le dossier patient demandé.';
      }
    });
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
    this.patientHistoryLoading = false;
    this.patientPacksLoading = false;
  }

  preparePackForPatient(patient: Patient): void {
    const patientId = Number((patient as any).P_id);
    if (!Number.isInteger(patientId) || patientId < 1) return;
    this.closeDetailsModal();
    void this.router.navigate(['/packs'], { queryParams: { patient_id: patientId } });
  }

  async archivePatient(patient: any): Promise<void> {
    if (!this.patientArchiveEnabled || this.apiRole !== 'admin') {
      this.saveError = 'L’archivage logique reste suspendu jusqu’à l’activation des écritures sécurisées.';
      this.popup.notify(this.saveError, 'error', 'Archivage indisponible');
      return;
    }
    const label = `${patient?.P_prenom || ''} ${patient?.P_nom || ''}`.trim();
    if (!await this.popup.confirm(`Archiver le dossier ${label || `#${patient?.P_id}`} ? Le dossier sera conservé.`, 'Archiver le patient', 'Archiver')) return;
    const reason = (await this.popup.prompt('Indiquez le motif de l’archivage (500 caractères maximum).', '', 'Motif d’archivage'))?.trim() || '';
    if (!reason) return;
    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `archive-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.service.archivePatient(Number(patient.P_id), reason, requestId).subscribe({
      next: (result: any) => {
        if (Number(result?.success) !== 1) {
          this.saveError = result?.message || 'Le serveur n’a pas confirmé l’archivage.';
          return;
        }
        this.saveError = '';
        this.popup.notify('Le dossier patient a été archivé.', 'success');
        this.closeDetailsModal();
        this.loadPatients();
      },
      error: (error: any) => {
        this.saveError = error?.error?.message || `Échec de l’archivage (HTTP ${error?.status || 'inconnu'}).`;
        this.popup.notify(this.saveError, 'error', 'Archivage impossible');
      }
    });
  }

  async savePatient(): Promise<void> {
    this.saveError = '';
    if (!this.canMutateCurrentPatientForm) {
      this.saveError = 'Cette action n’est pas autorisée pour votre session.'; this.popup.notify(this.saveError, "error");
      return;
    }
    if (this.savingPatient || this.treatmentLoading || this.confirmingTreatmentRemoval) return;
    if (this.patientForm.invalid) {
      this.patientForm.markAllAsTouched();
      this.saveError = 'Vérifiez les champs obligatoires et les valeurs indiquées.'; this.popup.notify(this.saveError, "error");
      return;
    }

    if (this.patientMedicalDocumentsEnabled && this.prescriptionEntries.some(entry =>
      !entry.pendingArchive && (!entry.prescription_id || entry.registerDoctor) && entry.doctor_name?.trim() &&
      !entry.doctor_link_confirmed && (!/^\S+\s+\S+/.test(entry.doctor_name.trim()) ||
      !entry.doctor_specialty?.trim() || !/\d/.test(entry.doctor_phone || '') || (entry.doctor_establishment||'').length>190))) {
      this.saveError='Pour ajouter un médecin, renseignez prénom, nom, spécialité et téléphone. Établissement limité à 190 caractères.';
      this.popup.notify(this.saveError,'error');
      return;
    }
    const directCounterValues = this.patientForm.getRawValue();
    const hasDirectCounterValues = Number(directCounterValues.P_n || 0) !== 0 || Number(directCounterValues.P_nbs || 0) !== 0;
    const historicalCounterError = this.historicalCountersUpdateEnabled
      && (this.isEditMode || hasDirectCounterValues) ? this.validateHistoricalCounterValues() : '';
    if (historicalCounterError) {
      this.saveError = historicalCounterError;
      this.patientForm.get('P_nbs')?.markAsTouched();
      this.patientForm.get('P_n')?.markAsTouched();
      return;
    }

    const formValue: any = this.patientForm.getRawValue();
    const payload: any = { ...formValue };
    payload.P_c = this.isOtherPathology ? String(formValue.P_c_other || '').trim() : formValue.pathologyChoice === this.legacyPathologyChoice ? String(this.selectedPatient?.P_c || '') : String(formValue.pathologyChoice || '');
    if (this.isOtherPathology && !payload.P_c) { this.saveError = 'Précisez la pathologie ou le motif.'; this.patientForm.get('P_c_other')?.markAsTouched(); return; }
    delete payload.initial_pack;
    ['P_pt','pack_name','pack_price','pack_started_on','first_session_planned_at','valid_until','card_uid',
      'pathologyChoice','pathologySearch','P_c_other',
      'treatment_mode','treatment_type','treatment_name','treatment_sessions','treatment_done','treatment_price','treatment_amount_paid','treatment_started_on','treatment_first_session','treatment_valid_until','treatment_card_uid',
      'historical_paid_confirmed','physician_name','physician_specialty','physician_phone','physician_prescribed_on','physician_facility'].forEach(name => delete payload[name]);
    const phone = String(payload.P_tel || '').replace(/[\s()-]/g, '');
    payload.P_tel = phone;

    if (this.isEditMode) {
      if (!this.canManageMedicalData) { delete payload.P_c; delete payload.P_notes; }
      const countersKnown = this.selectedPatient?.P_n !== null && this.selectedPatient?.P_n !== undefined
        && this.selectedPatient?.P_nbs !== null && this.selectedPatient?.P_nbs !== undefined;
      const existingPackId = Number(formValue.pack_id || 0);
      const counterChanged = countersKnown && (Number(payload.P_nbs) !== Number(this.selectedPatient?.P_nbs)
        || Number(payload.P_n) !== Number(this.selectedPatient?.P_n));
      if (!this.historicalCountersUpdateEnabled || !counterChanged) {
        delete payload.P_nbs;
        delete payload.P_n;
      }
      if (counterChanged) { payload.expected_P_nbs = this.selectedPatient?.P_nbs ?? null; payload.expected_P_n = this.selectedPatient?.P_n ?? null; }
      ['pack_id','pack_name','pack_sessions_total','pack_sessions_completed','pack_price','pack_amount_paid','pack_started_on','pack_valid_until','pack_base_sessions_total','pack_base_sessions_completed'].forEach(key => delete payload[key]);
      const noDocumentedPack = !Number(formValue.pack_id || 0);
      if (existingPackId && this.treatmentMode === 'none') {
        if (!this.patientTreatmentUpdateEnabled || !this.packMutationsEnabled || this.apiRole !== 'admin') {
          this.saveError = 'Seul un administrateur autorisé peut retirer le traitement en conservant les séances et validations.';
          this.popup.notify(this.saveError, 'error'); return;
        }
        this.confirmingTreatmentRemoval = true;
        let cancelConfirmed = false;
        try {
          const completed = Math.max(0, Number(this.selectedPatient?.sessions_completed ?? this.selectedPatient?.done_sessions ?? 0));
          const total = Math.max(completed, Number(this.selectedPatient?.sessions_total ?? this.selectedPatient?.sessions_added ?? 0));
          cancelConfirmed = await this.popup.confirm(`Confirmez le retrait du traitement (${completed} séance(s) effectuée(s) sur ${total}). Les séances effectuées et leurs validations RFID/Rendez-vous seront conservées; seules les séances non réalisées seront retirées du quota. Les paiements seront annulés dans la comptabilité, sans remboursement bancaire automatique.`, 'Retirer le traitement', 'Confirmer le retrait');
        } finally { this.confirmingTreatmentRemoval = false; }
        if (!cancelConfirmed) return;
        if (!this.existingTreatmentRequestId) this.existingTreatmentRequestId = this.createIdempotencyKey();
        if (!this.existingTreatmentRequestId) { this.saveError = 'Impossible de préparer une demande sécurisée.'; return; }
        payload.treatment_operation = {
          action: 'cancel_current_pack', request_id: this.existingTreatmentRequestId,
          pack_id: existingPackId,
          expected_P_n: Number(this.selectedPatient?.P_n),
          expected_P_nbs: Number(this.selectedPatient?.P_nbs)
        };
      } else if (existingPackId) {
        const oldTotal = Number(formValue.pack_base_sessions_total ?? this.selectedPatient?.sessions_total ?? this.selectedPatient?.sessions_added);
        const oldCompleted = Number(formValue.pack_base_sessions_completed ?? this.selectedPatient?.sessions_completed ?? this.selectedPatient?.done_sessions);
        const basePlanned = Number(this.selectedPatient?.P_n) - oldTotal;
        const baseDone = Number(this.selectedPatient?.P_nbs) - oldCompleted;
        const rawSessions = formValue.treatment_sessions;
        const rawCompleted = formValue.treatment_done;
        const sessionsEntered = rawSessions !== '' && rawSessions !== null && rawSessions !== undefined;
        const completedEntered = rawCompleted !== '' && rawCompleted !== null && rawCompleted !== undefined;
        const enteredPackSessions = sessionsEntered ? Number(rawSessions) : oldTotal;
        const enteredPackDone = completedEntered ? Number(rawCompleted) : oldCompleted;
        const rawMoney = (value: unknown): number | null => {
          if (value === null || value === undefined || String(value).trim() === '') return null;
          const normalized = String(value).replace(/\s/g, '').replace(',', '.');
          return /^\d{1,9}(?:\.\d{1,3})?$/.test(normalized) ? Number(normalized) : Number.NaN;
        };
        const unitPrice = rawMoney(formValue.treatment_price);
        const paidInput = this.parsePaid(formValue.treatment_amount_paid);
        if (this.patientForm.get('treatment_amount_paid')?.dirty && paidInput === null) {
          this.saveError = 'Saisissez le montant payé ou indiquez 0 pour un paiement nul.';
          return;
        }
        if (paidInput !== null && !Number.isFinite(paidInput)) {
          this.saveError = 'Montant payé invalide. Saisissez un nombre positif ou nul avec trois décimales au maximum.';
          return;
        }
        const oldPackPrice = this.selectedPatient?.pack_price === null || this.selectedPatient?.pack_price === undefined
          ? null : Number(this.selectedPatient.pack_price);
        const oldUnitPrice = this.originalTreatmentType === 'single' && oldTotal > 0 && oldPackPrice !== null
          ? oldPackPrice / oldTotal : oldPackPrice;
        const oldPaidValue = this.selectedPatient?.amount_paid ?? this.selectedPatient?.pack_amount_paid ?? formValue.pack_amount_paid;
        const oldPaid = oldPaidValue === null || oldPaidValue === undefined || oldPaidValue === '' ? null : Number(oldPaidValue);
        const targetPaid = paidInput === null ? oldPaid : paidInput;
        const paymentChanged = paidInput !== null && oldPaid !== null && Math.abs(paidInput - oldPaid) > 0.0005;
        if (paymentChanged && this.paymentLockReason) {
          this.saveError = this.paymentLockReason;
          return;
        }
        const ledger = this.selectedPatient?.payment_ledger_total;
        if (paymentChanged && ledger != null && Math.round(paidInput * 1000) < Math.round(oldPaid * 1000) - Math.round(Number(ledger) * 1000)) {
          this.saveError = 'Ce montant est inférieur au paiement historique non modifiable. Une vérification comptable est nécessaire.';
          return;
        }
        const baselineName = String(this.selectedPatient?.pack_name ?? this.selectedPatient?.display_pack_name ?? '').trim();
        const enteredName = String(formValue.treatment_name || '').trim();
        const normalizeDate = (value: unknown): string => String(value || '').replace(' ', 'T').slice(0, 16);
        const startedOn = String(formValue.treatment_started_on || '');
        const firstSession = normalizeDate(formValue.treatment_first_session);
        const validUntil = String(formValue.treatment_valid_until || '');
        const packCountersChanged = enteredPackSessions !== oldTotal || enteredPackDone !== oldCompleted;
        const packMetadataChanged = this.treatmentMode !== this.originalTreatmentType
          || (!!enteredName && enteredName !== baselineName)
          || (unitPrice !== null && (oldUnitPrice === null || !Number.isFinite(unitPrice) || Math.abs(unitPrice - oldUnitPrice) > 0.0005))
          || (paidInput !== null && (oldPaid === null || !Number.isFinite(paidInput) || Math.abs(paidInput - oldPaid) > 0.0005))
          || startedOn !== String(this.selectedPatient?.started_on || '')
          || firstSession !== normalizeDate(this.selectedPatient?.first_session_planned_at)
          || validUntil !== String(this.selectedPatient?.valid_until || '');
        const treatmentChanged = packCountersChanged || packMetadataChanged;

        // A profile or dossier-counter edit must not revalidate untouched pack
        // fields. Only translate changed lifetime counters into this pack's
        // delta; the server still verifies validations and reconciles atomically.
        if (treatmentChanged) {
          const sessions = counterChanged ? Number(formValue.P_n) - basePlanned : enteredPackSessions;
          const completed = counterChanged ? Number(formValue.P_nbs) - baseDone : enteredPackDone;
          const priceForValidation = unitPrice ?? oldUnitPrice;
          const totalPrice = this.treatmentMode === 'single'
            ? (unitPrice !== null ? unitPrice * sessions : oldPackPrice)
            : (unitPrice ?? oldPackPrice);
          if (paymentChanged && (totalPrice === null || paidInput > totalPrice)) {
            this.saveError = totalPrice === null ? 'Prix du traitement indisponible.' : 'Le montant payé dépasse le prix du traitement.';
            return;
          }
          if (!this.patientTreatmentUpdateEnabled || !this.packMutationsEnabled || !Number.isInteger(sessions) || sessions < 1 || sessions > 1000
            || !Number.isInteger(completed) || completed < 0 || completed > sessions || !Number.isInteger(oldTotal) || !Number.isInteger(oldCompleted)
            || (counterChanged && (!Number.isInteger(basePlanned) || !Number.isInteger(baseDone)))
            || (treatmentChanged && this.hasPackPaymentAccess && unitPrice !== null && (totalPrice === null || !Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 100000000))
            || (treatmentChanged && this.canCorrectPatientPackPayments && targetPaid !== null && (!Number.isFinite(oldPaid as number) || !Number.isFinite(targetPaid) || targetPaid < 0 || (totalPrice !== null && targetPaid > totalPrice)))
            || (treatmentChanged && this.treatmentMode === 'pack' && !enteredName && !baselineName)
            || (treatmentChanged && validUntil && startedOn && validUntil < startedOn)) {
            this.saveError = 'Vérifiez le type de traitement, les séances, les montants et les dates.'; this.popup.notify(this.saveError, 'error'); return;
          }
          payload.pack_id = existingPackId;
          if (sessions !== oldTotal) { payload.sessions_total = sessions; payload.expected_sessions_total = oldTotal; }
          if (completed !== oldCompleted) { payload.sessions_completed = completed; payload.expected_sessions_completed = oldCompleted; }
          if (treatmentChanged) {
            if (this.treatmentMode !== this.originalTreatmentType) payload.treatment_type = this.treatmentMode;
            if (this.treatmentMode === 'single' && (this.treatmentMode !== this.originalTreatmentType || enteredName !== baselineName)) payload.pack_name = 'Séances à l’unité';
            else if (this.treatmentMode === 'pack' && (enteredName !== baselineName || this.treatmentMode !== this.originalTreatmentType)) payload.pack_name = enteredName || baselineName;
            if (unitPrice !== null && this.hasPackPaymentAccess && (oldUnitPrice === null || Math.abs(unitPrice - oldUnitPrice) > 0.0005)) {
              payload.pack_price = this.treatmentMode === 'single' ? unitPrice * sessions : unitPrice;
            }
            if (startedOn !== String(this.selectedPatient?.started_on || '')) payload.pack_started_on = startedOn || null;
            if (firstSession !== normalizeDate(this.selectedPatient?.first_session_planned_at)) payload.first_session_planned_at = firstSession || null;
            if (validUntil !== String(this.selectedPatient?.valid_until || '')) payload.valid_until = validUntil || null;
          }
          if (treatmentChanged && this.canCorrectPatientPackPayments && paidInput !== null && oldPaid !== null && targetPaid !== null && Number.isFinite(targetPaid)
            && Math.abs(targetPaid - oldPaid) > 0.0005) {
            if (!this.existingPaymentRequestId) this.existingPaymentRequestId = this.createIdempotencyKey();
            if (!this.existingPaymentRequestId) { this.saveError = 'Impossible de préparer une correction financière sécurisée.'; return; }
            payload.amount_paid = targetPaid;
            payload.expected_amount_paid = oldPaid;
            payload.request_id = this.existingPaymentRequestId;
          }
        }
      }
      const shouldAssignNewPack = this.isEditMode && noDocumentedPack && !this.legacyReconciliationMode && this.treatmentMode !== 'none';
      const shouldReconcileLegacy = this.isEditMode && noDocumentedPack && this.legacyReconciliationMode;
      if (shouldAssignNewPack || shouldReconcileLegacy) {
        const currentPlanned = Number(this.selectedPatient?.P_n);
        const currentCompleted = Number(this.selectedPatient?.P_nbs);
        const planned = counterChanged ? Number(formValue.P_n) : currentPlanned;
        const completed = counterChanged ? Number(formValue.P_nbs) : currentCompleted;
        const enteredTotal = Number(formValue.treatment_sessions);
        const enteredDone = Number(formValue.treatment_done);
        const enteredPrice = formValue.treatment_price === '' || formValue.treatment_price === null ? null : Number(formValue.treatment_price);
        const recordedPackPrice = enteredPrice === null ? null
          : (shouldAssignNewPack && this.treatmentMode === 'single' ? enteredPrice * enteredTotal : enteredPrice);
        const enteredPaid = this.hasPackPaymentAccess ? Number(formValue.treatment_amount_paid) : 0;
        const remaining = enteredTotal - enteredDone;
        if (!this.patientTreatmentUpdateEnabled || (shouldReconcileLegacy && (!Number.isInteger(planned) || !Number.isInteger(completed)))
          || !Number.isInteger(enteredTotal) || enteredTotal < 1 || enteredTotal > (shouldReconcileLegacy ? 100000 : 1000)
          || !Number.isInteger(enteredDone) || enteredDone < 0 || enteredDone > enteredTotal
          || (enteredPrice !== null && (!Number.isFinite(enteredPrice) || enteredPrice < 0))
          || (shouldAssignNewPack && (enteredPrice === null || !Number.isFinite(recordedPackPrice) || Number(recordedPackPrice) > 100000000))
          || !Number.isFinite(enteredPaid) || enteredPaid < 0 || (recordedPackPrice !== null && enteredPaid > recordedPackPrice)
          || (this.treatmentMode === 'pack' && !String(formValue.treatment_name || '').trim())
          || (formValue.treatment_valid_until && formValue.treatment_started_on && formValue.treatment_valid_until < formValue.treatment_started_on)) {
          this.saveError = 'Vérifiez les séances, le nom, les montants et les dates du traitement.'; this.popup.notify(this.saveError, 'error'); return;
        }
        if (shouldAssignNewPack && !formValue.treatment_started_on) {
          this.saveError = 'Un nouveau pack exige une date de début.'; this.popup.notify(this.saveError, 'error'); return;
        }
        if (shouldReconcileLegacy && (!this.canReconcileLegacyBalance || enteredTotal !== planned || enteredDone !== completed
          || remaining < 1 || !formValue.historical_paid_confirmed || !Number.isFinite(Number(this.selectedPatient?.P_pt)))) {
          this.saveError = 'La régularisation doit reprendre les compteurs actuels et confirmer le paiement historique déjà inclus dans P_pt.'; this.popup.notify(this.saveError, 'error'); return;
        }
        if (shouldAssignNewPack && enteredPaid > 0 && !this.hasPackPaymentAccess) {
          this.saveError = 'Permission financière requise pour enregistrer le nouveau versement.'; this.popup.notify(this.saveError, 'error'); return;
        }
        if (!this.existingTreatmentRequestId) this.existingTreatmentRequestId = this.createIdempotencyKey();
        if (!this.existingTreatmentRequestId) { this.saveError = 'Impossible de préparer une demande idempotente sécurisée.'; return; }
        payload.treatment_operation = {
          action: shouldReconcileLegacy ? 'reconcile_legacy' : 'assign_new_pack',
          request_id: this.existingTreatmentRequestId,
          treatment_type: this.treatmentMode,
          pack_name: this.treatmentMode === 'single' ? 'Séances à l’unité' : String(formValue.treatment_name || '').trim(),
          sessions_total: enteredTotal,
          sessions_completed: enteredDone,
          pack_price: recordedPackPrice,
          amount_paid: enteredPaid,
          started_on: formValue.treatment_started_on || null,
          first_session_planned_at: formValue.treatment_first_session || null,
          valid_until: formValue.treatment_valid_until || null,
          historical_paid_confirmed: shouldReconcileLegacy,
          expected_P_n: counterChanged ? planned : currentPlanned,
          expected_P_nbs: counterChanged ? completed : currentCompleted,
          expected_P_pt: this.selectedPatient?.P_pt ?? null
        };
      }
      this.savingPatient = true;
      this.service.updatePatient(payload).subscribe({
        next: (result: any) => {
          if (Number(result?.success) !== 1) {
            this.savingPatient = false;
            this.saveError = result?.message || 'Le serveur n’a pas confirmé la modification.'; this.popup.notify(this.saveError, "error");
            return;
          }
          const confirmPayment = (paid: unknown) => {
            if (payload.amount_paid !== undefined && (paid == null || String(paid).trim() === '' ||
                Math.round(Number(paid)*1000)!==Math.round(payload.amount_paid*1000))) {
              this.savingPatient=false;
              this.saveError='Paiement non confirm\u00e9 par le journal. Rechargez la fiche avant toute nouvelle op\u00e9ration.';
              return;
            }
            this.selectedPatient={...this.selectedPatient,...payload};
          const finish=()=>{this.savingPatient=false;this.popup.notify('Patient modifié avec succès.', 'success');this.closeFormModal();this.loadPatients();if(counterChanged&&this.historicalCountersUpdateEnabled)this.loadCounterAnomalies();this.service.notifyPatientDataChanged();};
          const patientId=Number(payload.P_id);
          this.savePrescriberIfProvided(patientId,finish);
          };
          if (payload.amount_paid !== undefined && !Object.prototype.hasOwnProperty.call(result,'verified_paid')) {
            // Pre-V1 server after rollback. Read the ledger without retrying the mutation.
            this.service.getPatientPacks(Number(payload.P_id), payload.P_region, {treatment_type:'all'}).subscribe({
              next: response => {
                const row = response?.success == 1 && Array.isArray(response.data)
                  ? response.data.find((p:any) => Number(p.patient_id)===Number(payload.P_id) && Number(p.pack_id)===Number(payload.pack_id)) : null;
                confirmPayment(row?.amount_paid);
              },
              error: () => confirmPayment(null)
            });
          } else confirmPayment(result.verified_paid);
        },
        error: (error: any) => {
          this.savingPatient = false;
          const message = error?.error?.message;
          if (payload.amount_paid !== undefined && message === 'Payment changed; reload patient') {
            this.saveError = 'Le paiement a été modifié entre-temps. Rechargez le dossier avant toute nouvelle correction.';
          } else if (payload.amount_paid !== undefined && error?.status === 403) {
            this.saveError = 'Correction refusée. Vérifiez vos droits de paiement pour ce centre.';
          } else {
            this.saveError = message || 'Échec de modification (HTTP ' + (error?.status ?? 'inconnu') + ').';
          }
        }
      });
      return;
    }

    if (this.treatmentMode !== 'none') {
      // The first pack contributes the full quota through ohbAddPack.
      payload.initial_counters = { planned_sessions: 0, completed_sessions: 0 };
      delete payload.P_nbs;
      delete payload.P_n;
    } else {
      payload.treatment_type = 'none';
      if ((Number(formValue.P_n || 0) !== 0 || Number(formValue.P_nbs || 0) !== 0) && !this.historicalCountersUpdateEnabled) {
        this.saveError = 'La correction des compteurs exige la capacité de validation historique.';
        this.popup.notify(this.saveError, 'error');
        return;
      }
    }
    if (!this.isEditMode && this.treatmentMode !== 'none') {
      const rawPrice = formValue.treatment_price;
      const packPrice = rawPrice === '' || rawPrice === null ? null : Number(rawPrice), paid = formValue.treatment_amount_paid === '' || formValue.treatment_amount_paid === null ? 0 : Number(formValue.treatment_amount_paid), sessions = Number(formValue.treatment_sessions), done = Number(formValue.treatment_done);
      const totalPrice = packPrice === null ? null : this.treatmentMode === 'single' ? packPrice * sessions : packPrice;
      const unitPrice = this.treatmentMode === 'single' ? packPrice : null;
      if (!this.patientsCreateWithPackEnabled || !this.packMutationsEnabled || !Number.isInteger(sessions) || sessions < 1 || sessions > 1000 || !Number.isInteger(done) || done < 0 || done > sessions || (totalPrice !== null && (!Number.isFinite(totalPrice) || totalPrice < 0)) || !Number.isFinite(paid) || paid < 0 || (totalPrice === null && paid > 0) || (totalPrice !== null && paid > totalPrice) || !formValue.treatment_started_on || (this.treatmentMode === 'pack' && (!String(formValue.treatment_name || "").trim())) || (formValue.treatment_valid_until && formValue.treatment_valid_until < formValue.treatment_started_on)) { this.saveError = 'Vérifiez le nombre de séances, les dates et les montants du traitement.'; this.popup.notify(this.saveError, "error"); return; }
      if (paid > 0 && !this.hasPackPaymentAccess) { this.saveError = 'Votre compte ne peut pas enregistrer un paiement initial.'; this.popup.notify(this.saveError, "error"); return; }
      payload.initial_pack = { request_id: this.initialPackRequestId || this.createIdempotencyKey(), treatment_type:this.treatmentMode, pack_name: this.treatmentMode==='single' ? 'Séances à l’unité' : String(formValue.treatment_name).trim(), sessions, sessions_completed:done, pack_price: totalPrice, unit_price:unitPrice, amount: paid, started_on: formValue.treatment_started_on, first_session_planned_at:formValue.treatment_first_session || null, valid_until: formValue.treatment_valid_until || null, card_uid: String(formValue.treatment_card_uid || '').trim() || null };
      if (!payload.initial_pack.request_id) { this.saveError = 'Impossible de générer la clé sécurisée de demande. Réessayez.'; this.popup.notify(this.saveError, "error"); return; }
      this.initialPackRequestId = payload.initial_pack.request_id;
    }

    this.savingPatient = true;
    this.service.createPatient(payload).subscribe({
      next: (result: any) => {
        if (Number(result?.success) !== 1 || !Number.isInteger(Number(result?.patient_id)) || Number(result.patient_id) < 1) {
          this.savingPatient = false;
          this.saveError = result?.message || 'Le serveur n’a pas confirmé l’enregistrement du patient.'; this.popup.notify(this.saveError, "error");
          return;
        }
        const finish=()=>{this.savingPatient=false;this.popup.notify(result?.initial_pack ? 'Patient et traitement enregistrés.' : 'Patient ajouté avec succès.', 'success');this.closeFormModal();this.currentPage=1;this.loadPatients();};
        this.savePrescriberIfProvided(Number(result.patient_id),finish);
      },
      error: (error: any) => {
        this.savingPatient = false;
        this.saveError = error?.error?.message || `Échec de l’ajout (HTTP ${error?.status || 'inconnu'}).`;
        // For an ambiguous transport/server failure, keep the same payload and
        // idempotency key available for a safe retry. Editing remains locked.
        this.initialPackRetryLocked = !!payload.initial_pack && (!error?.status || error.status >= 500);
        this.popup.notify(this.saveError, 'error', 'Création impossible');
      }
    });
  }

  private validateHistoricalCounterValues(): string {
    const doneValue = this.patientForm.get('P_nbs')?.value;
    const plannedValue = this.patientForm.get('P_n')?.value;
    const done = Number(doneValue);
    const planned = Number(plannedValue);
    if (doneValue == null || plannedValue == null) {
      return 'Renseignez les deux compteurs historiques.';
    }
    if (!Number.isInteger(done) || !Number.isInteger(planned) || done < 0 || planned < 0 || done > 100000 || planned > 100000) {
      return 'Les compteurs doivent être des nombres entiers positifs ou nuls.';
    }
    if (done > planned) return 'Les séances effectuées ne peuvent pas dépasser les séances attribuées.';
    return '';
  }

  private createIdempotencyKey(): string | null {
    try {
      const cryptoApi = (globalThis as any).crypto;
      if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
      if (typeof cryptoApi?.getRandomValues !== 'function') return null;
      const bytes = cryptoApi.getRandomValues(new Uint8Array(16)) as Uint8Array;
      return Array.from(bytes as ArrayLike<number>, (value: number) => value.toString(16).padStart(2, '0')).join('');
    } catch { return null; }
  }

  private toDatetimeLocal(value: any): string {
    if (!value) return '';
    const normalized = String(value).replace(' ', 'T');
    return normalized.length >= 16 ? normalized.slice(0, 16) : normalized;
  }

  loadAdmin(): void {
  this.service.getSignladmin(1).subscribe({
    next: (res: any) => {

      const admin = res?.data || {};

      this.logo = admin.logo || '';
      this.photo = admin.img || '';

      console.log('LOGO =>', this.logo);
      console.log('PHOTO =>', this.photo);
    },
    error: (err) => {
      console.log(err);
    }
  });
}
}
