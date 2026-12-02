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
  counterCorrectionReason = '';
  showCounterAnomaliesModal = false;
  apiAuthenticated = false;
  apiRole = '';
  savingPatient = false;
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
    treatment_sessions: [1, [Validators.required, Validators.min(1), Validators.max(100000)]],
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
    private popup: AdminPopupService
  ) {}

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
        this.patientPackPaymentCorrectionsEnabled = capabilities.patientPackPaymentCorrections === true;
        this.historicalCountersUpdateEnabled = capabilities.patientHistoricalCounters === true;
        if (this.historicalCountersUpdateEnabled) this.loadCounterAnomalies();
        this.historicalReadOnly = !this.patientUpdateEnabled;
        this.packMutationsEnabled = capabilities.packs === true && ['admin', 'manager', 'medical'].includes(this.apiRole);
        this.packPaymentMutationsEnabled = capabilities.packPayments === true && ['admin', 'finance'].includes(this.apiRole);
        this.rfidCardsEnabled = capabilities.rfidCards === true && ['admin', 'manager', 'medical'].includes(this.apiRole);
        this.patientArchiveEnabled = capabilities.patientArchive === true && this.apiRole === 'admin';
        this.syncMutationFormControls();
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

  private syncMutationFormControls(): void {
    const setEnabled = (name: string, enabled: boolean) => {
      const control = this.patientForm.get(name);
      if (!control) return;
      if (enabled) control.enable({ emitEvent: false });
      else control.disable({ emitEvent: false });
    };
    const canEdit = this.canMutateCurrentPatientForm;
    setEnabled('P_nbs', this.isEditMode && canEdit && this.historicalCountersUpdateEnabled);
    setEnabled('P_n', this.isEditMode && canEdit && this.historicalCountersUpdateEnabled);
  }

  get canManageMedicalData(): boolean { return this.apiRole === 'admin' || this.apiRole === 'medical'; }
  get canAccessPatientMedicalRecords(): boolean { return this.apiAuthenticated; }
  get canReadHistoricalCounters(): boolean { return this.canManageMedicalData || this.historicalCountersUpdateEnabled; }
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
    this.counterCorrectionReason = '';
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
    // Selection and field visibility are local UI state. Saving remains gated
    // separately by the patient and pack mutation capabilities.
    if (this.initialPackRetryLocked) {
      this.treatmentType = mode;
      return;
    }
    this.treatmentDrafts[this.treatmentType] = this.currentTreatmentDraft();
    this.legacyReconciliationMode = false;
    const targetDraft = this.treatmentDrafts[mode];
    this.treatmentType = mode;
    this.treatmentTypeTouched = true;
    this.patientForm.patchValue({
      ...(targetDraft || {}),
      treatment_mode: mode,
      treatment_type: mode
    }, { emitEvent: true });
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
  get treatmentBalance(): string { const rawPrice=this.patientForm.get('treatment_price')?.value; const rawPaid=this.patientForm.get('treatment_amount_paid')?.value; if(rawPrice===''||rawPrice===null||rawPrice===undefined||rawPaid===''||rawPaid===null||rawPaid===undefined)return 'Indisponible'; const paid=Number(rawPaid); return Number.isFinite(paid)?this.formatDinar(Math.max(0,this.treatmentPriceTotal-paid)):'Indisponible'; }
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
    this.counterCorrectionReason = '';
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
    this.service.getPatientPacks(Number(patient.P_id), String(patient.P_region || '')).subscribe({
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
    const entries=this.prescriptionEntries.filter((entry:any)=>Object.values(entry).some((value:any)=>typeof value==='string'&&value.trim())||(entry.pendingFiles?.length>0)||entry.prescription_id);
    const saveAt=(index:number):void=>{
      if(index>=entries.length){if(this.isEditMode)this.loadMedicalRecordLists(patientId);done();return;}
      const entry=entries[index];
      const values={patient_id:patientId,doctor_name:entry.doctor_name||'',doctor_specialty:entry.doctor_specialty||'',doctor_phone:entry.doctor_phone||'',doctor_establishment:entry.doctor_establishment||'',prescription_date:entry.prescription_date||'',notes:entry.notes||''};
      const prescriptionId=Number(entry.prescription_id||0);
      const save=prescriptionId?this.service.updatePatientPrescriptions('update',{...values,prescription_id:prescriptionId}):this.service.updatePatientPrescriptions('create',values);
      save.subscribe({next:(r:any)=>{
        if(Number(r?.success)!==1){this.savingPatient=false;this.saveError=r?.message||'Les informations du médecin n’ont pas été enregistrées.';return;}
        const savedId=Number(r?.prescription_id||r?.id||r?.data?.prescription_id||r?.data?.id||prescriptionId);
        entry.prescription_id=savedId||entry.prescription_id; this.patientPrescriber=entry;
        const files:File[]=entry.pendingFiles||[];entry.pendingFiles=[];
        const uploadAt=(fileIndex:number):void=>{if(fileIndex>=files.length){saveAt(index+1);return;}this.service.uploadPatientPrescription(patientId,files[fileIndex],entry.prescription_id).subscribe({next:(upload:any)=>{if(Number(upload?.success)!==1){this.savingPatient=false;this.saveError=upload?.message||'Une ordonnance n’a pas pu être importée.';return;}uploadAt(fileIndex+1);},error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Une ordonnance n’a pas pu être importée.';}});};
        uploadAt(0);
      },error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Les informations du médecin n’ont pas été enregistrées.';}});
    };
    saveAt(0);
  }

  addPrescriptionEntry():void{this.prescriptionEntries.push({doctor_name:'',doctor_specialty:'',doctor_phone:'',doctor_establishment:'',prescription_date:'',notes:'',pendingFiles:[]});}
  removeNewPrescriptionEntry(index:number):void{if(this.prescriptionEntries[index]?.prescription_id)return;this.prescriptionEntries.splice(index,1);}
  selectPrescriptionFiles(entry:any,files:FileList|null):void{if(!files)return;const selected=Array.from(files);const allowed=new Set(['application/pdf','image/jpeg','image/png']);const invalid=selected.find(file=>file.size>10*1024*1024||!allowed.has(file.type));if(invalid){this.saveError='Chaque ordonnance doit être un PDF, JPEG ou PNG de 10 Mo maximum.';return;}this.saveError='';entry.pendingFiles=[...(entry.pendingFiles||[]),...selected];}
  treatmentPriceTotalLabel():string{return this.formatDinar(this.treatmentPriceTotal);}

  private saveTreatmentForExistingPatient(patientId:number, done:()=>void): void {
    const mode=this.treatmentMode;
    const packId=Number(this.patientForm.get('pack_id')?.value||0);
    if(mode==='none'){
      if(packId){this.savingPatient=false;this.saveError='Un traitement enregistré ne peut pas être supprimé depuis le formulaire; les validations doivent rester conservées.';return;}
      done();return;
    }
    const v:any=this.patientForm.getRawValue(); const sessions=Number(v.treatment_sessions); const price=Number(v.treatment_price); const totalPrice=mode==='single'?price*sessions:price;
    if(!this.patientTreatmentUpdateEnabled||!Number.isInteger(sessions)||sessions<1||sessions>1000||(this.hasPackPaymentAccess&&(!Number.isFinite(price)||price<0))||!v.treatment_started_on||(mode==='pack'&&(!String(v.treatment_name || "").trim()))||(v.treatment_valid_until&&v.treatment_valid_until<v.treatment_started_on)){
      this.savingPatient=false;this.saveError='Vérifiez les champs du traitement et les autorisations disponibles.';return;
    }
    if(packId){
      if(mode!==String(this.selectedPatient?.treatment_type||'pack')){this.savingPatient=false;this.saveError='Le type d’un traitement existant ne peut pas être converti, car cela modifierait le suivi des validations.';return;}
      const request:any={patient_id:patientId,pack_id:packId,expected_sessions_total:Number(v.pack_base_sessions_total),expected_sessions_completed:Number(v.pack_base_sessions_completed),sessions_total:sessions,sessions_completed:Number(v.treatment_done),pack_name:mode==='single'?'Séances à l’unité':String(v.treatment_name||'').trim(),started_on:v.treatment_started_on,first_session_planned_at:v.treatment_first_session||'',valid_until:v.treatment_valid_until||''};
      if(this.hasPackPaymentAccess) request.pack_price=totalPrice;
      const saveTreatment=()=>this.service.updatePatientTreatment(request).subscribe({next:(r:any)=>{if(Number(r?.success)!==1){this.savingPatient=false;this.saveError=r?.message||'La mise à jour du traitement a été refusée.';return;}this.saveExistingPaymentCorrection(patientId,packId,done);},error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'La mise à jour du traitement a échoué.';}});
      const oldPaid=Number(this.selectedPatient?.amount_paid);const newPaid=Number(v.treatment_amount_paid);
      if(this.canCorrectPatientPackPayments&&Number.isFinite(oldPaid)&&Number.isFinite(newPaid)&&newPaid<oldPaid-0.0005)this.saveExistingPaymentCorrection(patientId,packId,saveTreatment);else saveTreatment();return;
    }
    const paid=this.hasPackPaymentAccess?Number(v.treatment_amount_paid||0):0;
    if(paid>0&&!this.hasPackPaymentAccess){this.savingPatient=false;this.saveError='Permission financière requise pour enregistrer le versement initial.';return;}
    const requestId=this.createIdempotencyKey(); if(!requestId){this.savingPatient=false;this.saveError='Impossible de préparer une demande sécurisée.';return;}
    this.service.renewPatientPack(patientId,sessions,paid,requestId,{pack_name:mode==='single'?'Séances à l’unité':String(v.treatment_name||'').trim(),pack_price:totalPrice,started_on:v.treatment_started_on,first_session_planned_at:v.treatment_first_session||'',valid_until:v.treatment_valid_until||'',card_uid:v.treatment_card_uid||'',treatment_type:mode}).subscribe({next:(r:any)=>{if(Number(r?.success)!==1){this.savingPatient=false;this.saveError=r?.message||'Le traitement n’a pas été enregistré.';return;}done();},error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'Le traitement n’a pas été enregistré.';}});
  }

  private saveExistingPaymentCorrection(patientId:number,packId:number,done:()=>void):void{
    if(!this.canCorrectPatientPackPayments){done();return;}
    const current=Number(this.selectedPatient?.amount_paid);const target=Number(this.patientForm.get('treatment_amount_paid')?.value);
    if(!Number.isFinite(current)||!Number.isFinite(target)||Math.abs(current-target)<=0.0005){done();return;}
    const requestId=this.createIdempotencyKey();if(!requestId){this.savingPatient=false;this.saveError='Impossible de préparer une correction financière sécurisée.';return;}
    this.service.correctPatientPackPayments({pack_id:packId,expected_amount_paid:current,amount_paid:target,request_id:requestId}).subscribe({next:(r:any)=>{if(Number(r?.success)!==1){this.savingPatient=false;this.saveError=r?.message||'La correction du montant payé a été refusée.';return;}this.selectedPatient={...this.selectedPatient,amount_paid:r.amount_paid};done();},error:(e:any)=>{this.savingPatient=false;this.saveError=e?.error?.message||'La correction du montant payé a échoué.';}});
  }

  private loadMedicalRecordLists(patientId:number): void {
    if(!this.canAccessPatientMedicalRecords){this.patientPrescriber=null;this.patientDoctors=[];this.patientPrescriptions=[];this.prescriptionEntries=[];this.patientPrescriptionsError='';return;}
    this.service.getPatientMedicalRecord(patientId).subscribe({next:(r:any)=>{const payload=r?.data&&!Array.isArray(r.data)&&typeof r.data==='object'?r.data:r;const records=Array.isArray(payload?.prescriptions)?payload.prescriptions:Array.isArray(r?.data)?r.data:[];this.patientPrescriptions=records;this.patientDoctors=Array.isArray(payload?.doctors)?payload.doctors:records.filter((row:any)=>row.doctor_name||row.doctor_specialty);const doctors=this.patientDoctors;this.prescriptionEntries=records.length?records.map((row:any)=>({...doctors.find((doctor:any)=>Number(doctor.prescription_id)===Number(row.prescription_id)),...row,pendingFiles:[]})):doctors.length?doctors.map((doctor:any)=>({...doctor,pendingFiles:[]})):[{doctor_name:'',doctor_specialty:'',doctor_phone:'',doctor_establishment:'',prescription_date:'',notes:'',pendingFiles:[]}];this.patientPrescriber=doctors[0]||records[0]||null;this.patientPrescriptionsError='';},error:(e:any)=>{this.patientDoctors=[];this.patientPrescriptions=[];this.patientPrescriptionsError=e?.error?.message||'Ordonnances non accessibles avec cette session.';}});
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
    this.selectedPatient = { ...this.selectedPatient, ...pack };
    const type = pack.treatment_type === 'single' ? 'single' : 'pack';
    this.originalTreatmentType = type;
    if (!this.treatmentTypeTouched) this.treatmentType = type;
    this.patientForm.patchValue({ treatment_mode:this.treatmentType, treatment_type:this.treatmentType, treatment_name:pack.pack_name || '', treatment_sessions:Number(pack.sessions_total ?? pack.sessions_added ?? 1), treatment_done:Number(pack.sessions_completed ?? pack.done_sessions ?? 0), treatment_price:type==='single' && Number(pack.sessions_total)>0 ? Number(pack.pack_price || 0)/Number(pack.sessions_total) : (pack.pack_price ?? ''), treatment_amount_paid:pack.amount_paid ?? '0', treatment_started_on:pack.started_on || '', treatment_first_session:pack.first_session_planned_at ? String(pack.first_session_planned_at).replace(' ','T').slice(0,16) : '', treatment_valid_until:pack.valid_until || '', treatment_card_uid:pack.card_uid || '', pack_id:pack.pack_id, pack_base_sessions_total:Number(pack.sessions_total ?? pack.sessions_added ?? 0), pack_base_sessions_completed:Number(pack.sessions_completed ?? pack.done_sessions ?? 0) },{emitEvent:false});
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
    this.service.getPatientPacks(patientId, String((patient as any).P_region || '')).subscribe({
      next: (result: any) => {
        this.patientPacksLoading = false;
        if (Number(result?.success) !== 1 || !Array.isArray(result?.data)) {
          this.patientPackHistory = [];
          this.patientPacksError = result?.message || 'Historique des packs indisponible.';
          return;
        }
      this.patientPackHistory = result.data.filter((pack: any) => Number(pack.patient_id) === patientId && pack.metadata_available === true && pack.treatment_type !== 'single');
        this.legacyPatientBalance = Array.isArray(result?.legacy_balances)
          ? result.legacy_balances.find((balance: any) => Number(balance.patient_id) === patientId) || null
          : null;
        const current = this.patientPackHistory.find((pack: any) => pack.status !== 'Historique');
        if (current && this.selectedPatient && Number(this.selectedPatient.P_id) === patientId) {
          this.selectedPatient = {
            ...this.selectedPatient,
            pack_id: current.pack_id,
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

  savePatient(): void {
    this.saveError = '';
    if (!this.canMutateCurrentPatientForm) {
      this.saveError = 'Cette action n’est pas autorisée pour votre session.'; this.popup.notify(this.saveError, "error");
      return;
    }
    if (this.savingPatient || this.treatmentLoading) return;
    if (this.patientForm.invalid) {
      this.patientForm.markAllAsTouched();
      this.saveError = 'Vérifiez les champs obligatoires et les valeurs indiquées.'; this.popup.notify(this.saveError, "error");
      return;
    }

    const historicalCounterError = this.isEditMode && this.historicalCountersUpdateEnabled
      ? this.validateHistoricalCounterValues()
      : '';
    if (historicalCounterError) {
      this.saveError = historicalCounterError;
      this.patientForm.get('P_nbs')?.markAsTouched();
      this.patientForm.get('P_n')?.markAsTouched();
      return;
    }

    const formValue: any = this.patientForm.getRawValue();
    if (this.isEditMode && Number(formValue.pack_id || 0) > 0 && this.treatmentMode !== this.originalTreatmentType) {
      this.saveError = 'Le serveur ne permet pas encore de changer le type du traitement existant. Revenez au type initial pour conserver le pack, ses paiements et ses validations.'; this.popup.notify(this.saveError, "error");
      return;
    }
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
      const counterChanged = countersKnown && (Number(payload.P_nbs) !== Number(this.selectedPatient?.P_nbs)
        || Number(payload.P_n) !== Number(this.selectedPatient?.P_n));
      if (!this.historicalCountersUpdateEnabled || !counterChanged) {
        delete payload.P_nbs;
        delete payload.P_n;
      }
      if (counterChanged) { payload.expected_P_nbs = this.selectedPatient?.P_nbs ?? null; payload.expected_P_n = this.selectedPatient?.P_n ?? null; }
      if (counterChanged) {
        const reason = this.counterCorrectionReason.trim();
        if (reason.length < 8 || reason.length > 500) {
          this.saveError = 'Saisissez un motif de correction de 8 à 500 caractères.';
          return;
        }
        payload.counter_correction_reason = reason;
      }
      ['pack_id','pack_name','pack_sessions_total','pack_sessions_completed','pack_price','pack_amount_paid','pack_started_on','pack_valid_until','pack_base_sessions_total','pack_base_sessions_completed'].forEach(key => delete payload[key]);
      const noDocumentedPack = !Number(formValue.pack_id || 0);
      const shouldAssignNewPack = this.isEditMode && noDocumentedPack && !this.legacyReconciliationMode && this.treatmentMode !== 'none';
      const shouldReconcileLegacy = this.isEditMode && noDocumentedPack && this.legacyReconciliationMode;
      if (shouldAssignNewPack || shouldReconcileLegacy) {
        const planned = Number(this.selectedPatient?.P_n);
        const completed = Number(this.selectedPatient?.P_nbs);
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
          expected_P_n: planned,
          expected_P_nbs: completed,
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
          this.selectedPatient={...this.selectedPatient,...payload};
          const finish=()=>{this.savingPatient=false;this.popup.notify('Patient modifié avec succès.', 'success');this.closeFormModal();this.loadPatients();if(counterChanged&&this.historicalCountersUpdateEnabled)this.loadCounterAnomalies();this.service.notifyPatientDataChanged();};
          const patientId=Number(payload.P_id);
          if (payload.treatment_operation) this.savePrescriberIfProvided(patientId,finish);
          else this.saveTreatmentForExistingPatient(patientId,()=>this.savePrescriberIfProvided(patientId,finish));
        },
        error: (error: any) => { this.savingPatient = false; this.saveError = error?.error?.message || `Échec de modification (HTTP ${error?.status || 'inconnu'}).`; }
      });
      return;
    }

    delete payload.P_nbs;
    delete payload.P_n;
    if (!this.isEditMode && this.treatmentMode !== 'none') {
      const packPrice = Number(formValue.treatment_price), paid = Number(formValue.treatment_amount_paid), sessions = Number(formValue.treatment_sessions), done = Number(formValue.treatment_done);
      const totalPrice = this.treatmentMode === 'single' ? packPrice * sessions : packPrice;
      const unitPrice = this.treatmentMode === 'single' ? packPrice : null;
      if (!this.patientsCreateWithPackEnabled || !this.packMutationsEnabled || !Number.isInteger(sessions) || sessions < 1 || sessions > 1000 || !Number.isInteger(done) || done < 0 || done > sessions || !Number.isFinite(totalPrice) || totalPrice < 0 || !Number.isFinite(paid) || paid < 0 || paid > totalPrice || !formValue.treatment_started_on || (this.treatmentMode === 'pack' && (!String(formValue.treatment_name || "").trim())) || (formValue.treatment_valid_until && formValue.treatment_valid_until < formValue.treatment_started_on)) { this.saveError = 'Vérifiez le nombre de séances, les dates et les montants du traitement.'; this.popup.notify(this.saveError, "error"); return; }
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
