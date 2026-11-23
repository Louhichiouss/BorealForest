import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { Patient } from '../model/user';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-patient',
  templateUrl: './patient.component.html',
  styleUrls: ['./patient.component.css']
})
export class PatientComponent implements OnInit, OnDestroy {
  patients: Patient[] = [];
  filteredPatients: Patient[] = [];
  totalPatients = 0;
  currentPage = 1;
  pageSize = 20;
  totalPages = 0;
  historicalReadOnly = true;
  patientCreateEnabled = false;
  patientUpdateEnabled = false;
  packMutationsEnabled = false;
  packPaymentMutationsEnabled = false;
  rfidMutationsEnabled = false;
  patientArchiveEnabled = false;
  patientsLoading = false;
  patientsLoadError = '';
  apiAuthenticated = false;
  apiRole = '';
  savingPatient = false;
  saveError = '';

  searchText = '';
  centerFilter = '';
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
  isEditMode = false;
  selectedPatient: any = null;

  todayDate = new Date();

  patientForm = this.fb.group({
    P_id: [null],
    P_nom: ['', [Validators.required, Validators.maxLength(120)]],
    P_prenom: ['', [Validators.required, Validators.maxLength(120)]],
    P_tel: ['', [Validators.required, Validators.pattern(/^[2-9][0-9]{7}$/)]],
    P_email: ['', [Validators.required, Validators.email]],
    P_region: ['', Validators.required],
    P_c: ['', [Validators.required, Validators.maxLength(160)]],
    P_sexe: ['', Validators.required],
    source_marketing: ['', Validators.maxLength(50)],
    P_nbs: [{ value: 0, disabled: true }],
    P_n: [0, [Validators.required, Validators.min(0), Validators.max(1000)]],
    P_pt: ['', [Validators.required, Validators.min(0)]],
    pack_name: ['', Validators.maxLength(120)],
    pack_price: ['', Validators.min(0)],
    pack_started_on: [''],
    first_session_planned_at: [''],
    valid_until: [''],
    card_uid: [''],
    P_notes: ['', Validators.maxLength(10000)]
  });

  constructor(
    private appComponent: AppComponent,
    private service: ServiceService,
    private fb: FormBuilder,
    private router: Router,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService
  ) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  private capabilitySubscription?: Subscription;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private patientRequestId = 0;
  private capabilityRequestId = 0;

  ngOnInit(): void {
    this.authSubscription = this.authState.user$.subscribe(user => {
      if (user) this.onApiAuthenticated(user);
      else this.onApiLoggedOut();
    });
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      const changed = this.centerFilter !== center;
      this.centerFilter = center;
      if (changed && this.apiAuthenticated) this.loadPatients();
      else this.filteredPatients = [...this.patients];
    });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); this.capabilitySubscription?.unsubscribe(); if (this.searchTimer) clearTimeout(this.searchTimer); }

  onApiAuthenticated(user: any = {}): void { this.apiAuthenticated = true; this.apiRole = String(user?.role || ''); this.loadPatients(); this.loadMutationCapabilities(); }
  onApiLoggedOut(): void { this.patientRequestId++; this.capabilityRequestId++; this.capabilitySubscription?.unsubscribe(); this.apiAuthenticated = false; this.apiRole = ''; this.historicalReadOnly = true; this.patientCreateEnabled = false; this.patientUpdateEnabled = false; this.packMutationsEnabled = false; this.packPaymentMutationsEnabled = false; this.rfidMutationsEnabled = false; this.patientArchiveEnabled = false; this.patientsLoading = false; this.patientsLoadError = ''; this.patients = []; this.filteredPatients = []; this.totalPatients = 0; this.totalPages = 0; this.tunisCount = this.sousseCount = this.sfaxCount = 0; this.patientSessions = []; this.patientAppointments = []; this.patientPackHistory = []; this.patientPacksLoading = false; this.patientPacksError = ''; this.selectedPatient = null; this.patientHistoryError = ''; this.saveError = ''; this.showFormModal = false; this.showDetailsModal = false; }

  get canWritePatients(): boolean { return ['admin', 'manager', 'medical'].includes(this.apiRole); }
  get canMutateCurrentPatientForm(): boolean { return this.apiAuthenticated && this.canWritePatients && (this.isEditMode ? this.patientUpdateEnabled : this.patientCreateEnabled); }

  private loadMutationCapabilities(): void {
    const requestId = ++this.capabilityRequestId;
    this.capabilitySubscription?.unsubscribe();
    this.historicalReadOnly = true;
    this.patientCreateEnabled = false;
    this.patientUpdateEnabled = false;
    this.packMutationsEnabled = false;
    this.packPaymentMutationsEnabled = false;
    this.rfidMutationsEnabled = false;
    this.patientArchiveEnabled = false;
    this.capabilitySubscription = this.service.getMutationCapabilities().subscribe({
      next: (result: any) => {
        if (requestId !== this.capabilityRequestId || !this.apiAuthenticated || Number(result?.success) !== 1) return;
        const capabilities = result?.capabilities || {};
        this.patientCreateEnabled = capabilities.patientsCreate === true && this.canWritePatients;
        this.patientUpdateEnabled = capabilities.patientsUpdate === true && this.canWritePatients;
        this.historicalReadOnly = !this.patientUpdateEnabled;
        this.packMutationsEnabled = capabilities.packs === true && ['admin', 'manager', 'medical'].includes(this.apiRole);
        this.packPaymentMutationsEnabled = capabilities.packPayments === true && ['admin', 'finance'].includes(this.apiRole);
        this.rfidMutationsEnabled = capabilities.rfid === true && this.apiRole === 'admin';
        this.patientArchiveEnabled = capabilities.patientArchive === true && this.apiRole === 'admin';
        this.syncMutationFormControls();
      },
      error: () => {
        if (requestId !== this.capabilityRequestId) return;
        this.historicalReadOnly = true;
        this.patientCreateEnabled = false;
        this.patientUpdateEnabled = false;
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
    ['P_n','pack_name','pack_price','pack_started_on','first_session_planned_at','valid_until'].forEach(name => setEnabled(name, canEdit && this.packMutationsEnabled));
    setEnabled('P_pt', canEdit && this.packPaymentMutationsEnabled);
    setEnabled('card_uid', canEdit && this.rfidMutationsEnabled);
    setEnabled('P_nbs', false);
  }

  get canManageMedicalData(): boolean { return this.apiRole === 'admin' || this.apiRole === 'medical'; }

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
    return `${new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(amount)} DT`;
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
    this.service.getpatient(this.centerFilter, this.currentPage, this.pageSize, this.searchText).subscribe({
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
    this.selectedPatient = null;
    ['P_n','P_pt','pack_name','pack_price','pack_started_on','first_session_planned_at','valid_until','card_uid'].forEach(name => this.patientForm.get(name)?.enable());

    this.patientForm.reset({
      P_id: null,
      P_nom: '',
      P_prenom: '',
      P_tel: '',
      P_email: '',
      P_region: '',
      P_c: '',
      P_sexe: '',
      source_marketing: '',
      P_nbs: 0,
      P_n: 0,
      P_pt: '',
      pack_name: '',
      pack_price: '',
      pack_started_on: '',
      first_session_planned_at: '',
      valid_until: '',
      card_uid: '',
      P_notes: ''
    });
    this.syncMutationFormControls();

    this.showFormModal = true;
  }

  openEditModal(patient: any): void {
    if (!this.patientUpdateEnabled || !this.canWritePatients) return;
    this.isEditMode = true;
    this.selectedPatient = patient;
    ['P_nbs','P_n','P_pt'].forEach(name => this.patientForm.get(name)?.disable());

    this.patientForm.patchValue({
      P_id: patient.P_id,
      P_nom: patient.P_nom || '',
      P_prenom: patient.P_prenom || '',
      P_tel: patient.P_tel || '',
      P_email: patient.P_email || '',
      P_region: patient.P_region || '',
      P_c: patient.P_c || '',
      P_sexe: patient.P_sexe || '',
      source_marketing: patient.source_marketing || '',
      P_nbs: patient.P_nbs || 0,
      P_n: patient.P_n || 0,
      P_pt: patient.P_pt || '',
      pack_name: patient.pack_name || '',
      pack_price: patient.pack_price || '',
      pack_started_on: patient.started_on || patient.pack_started_on || '',
      first_session_planned_at: this.toDatetimeLocal(patient.first_session_planned_at),
      valid_until: patient.valid_until || '',
      card_uid: patient.card_uid || '',
      P_notes: patient.P_notes || ''
    });
    if (this.canManageMedicalData) {
      this.patientForm.get('P_c')?.enable();
      this.patientForm.get('P_notes')?.enable();
    } else {
      this.patientForm.get('P_c')?.disable();
      this.patientForm.get('P_notes')?.disable();
    }
    this.syncMutationFormControls();

    this.showFormModal = true;
  }

  closeFormModal(): void {
    this.showFormModal = false;
    this.savingPatient = false;
    this.saveError = '';
    ['P_n','P_pt','pack_name','pack_price','pack_started_on','first_session_planned_at','valid_until','card_uid'].forEach(name => this.patientForm.get(name)?.enable());
    this.patientForm.get('P_nbs')?.disable();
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
    this.showDetailsModal = true;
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
        this.patientPackHistory = result.data.filter((pack: any) => Number(pack.patient_id) === patientId && pack.metadata_available === true);
        const current = this.patientPackHistory.find((pack: any) => pack.status !== 'Historique');
        if (current && this.selectedPatient && Number(this.selectedPatient.P_id) === patientId) {
          this.selectedPatient = {
            ...this.selectedPatient,
            pack_id: current.pack_id,
            pack_name: current.pack_name,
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

  archivePatient(patient: any): void {
    if (!this.patientArchiveEnabled || this.apiRole !== 'admin') {
      this.saveError = 'L’archivage logique reste suspendu jusqu’à l’activation des écritures sécurisées.';
      return;
    }
    const label = `${patient?.P_prenom || ''} ${patient?.P_nom || ''}`.trim();
    if (!window.confirm(`Archiver le dossier ${label || `#${patient?.P_id}`} ? Le dossier ne sera pas supprimé.`)) return;
    const reason = window.prompt('Motif de l’archivage (obligatoire, 500 caractères maximum) :', '')?.trim() || '';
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
        this.closeDetailsModal();
        this.loadPatients();
      },
      error: (error: any) => {
        this.saveError = error?.error?.message || `Échec de l’archivage (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  savePatient(): void {
    this.saveError = '';
    if (!this.canMutateCurrentPatientForm) {
      this.saveError = 'Les dossiers historiques sont consultables uniquement. L’ajout et la modification attendent la validation des droits d’écriture et de la procédure de conservation.';
      return;
    }
    if (this.savingPatient) return;
    if (this.patientForm.invalid) {
      this.patientForm.markAllAsTouched();
      this.saveError = 'Vérifiez les champs obligatoires et les valeurs indiquées.';
      return;
    }

    const payload: any = this.patientForm.getRawValue();
    const phone = String(payload.P_tel || '').replace(/[\s()-]/g, '');
    payload.P_tel = phone;

    if (this.isEditMode) {
      // Session totals and payments are server-owned ledgers, never edited here.
      delete payload.P_nbs;
      delete payload.P_n;
      delete payload.P_pt;
      if (!this.canManageMedicalData) { delete payload.P_c; delete payload.P_notes; }
      if (!this.packMutationsEnabled) {
        delete payload.pack_name;
        delete payload.pack_price;
        delete payload.pack_started_on;
        delete payload.first_session_planned_at;
        delete payload.valid_until;
      }
      if (!this.rfidMutationsEnabled) delete payload.card_uid;
      if (!this.selectedPatient?.pack_id) {
        delete payload.pack_name;
        delete payload.pack_price;
        delete payload.pack_started_on;
        delete payload.first_session_planned_at;
        delete payload.valid_until;
      }
      this.savingPatient = true;
      this.service.updatePatient(payload).subscribe({
        next: (result: any) => {
          this.savingPatient = false;
          if (Number(result?.success) !== 1) {
            this.saveError = result?.message || 'Le serveur n’a pas confirmé la modification.';
            return;
          }
          alert('Patient modifié avec succès.');
          this.closeFormModal();
          this.loadPatients();
        },
        error: (error: any) => { this.savingPatient = false; this.saveError = error?.error?.message || `Échec de modification (HTTP ${error?.status || 'inconnu'}).`; }
      });
      return;
    }

    const duplicate = this.patients.some((p: any) => String(p.P_tel || '').replace(/[\s()-]/g, '') === phone || String(p.P_email || '').toLocaleLowerCase() === String(payload.P_email || '').toLocaleLowerCase());

    if (duplicate) {
      this.saveError = 'Un patient avec ce téléphone ou cette adresse e-mail existe déjà.';
      return;
    }

    delete payload.P_nbs;
    this.savingPatient = true;
    this.service.createPatient(payload).subscribe({
      next: (result: any) => {
        this.savingPatient = false;
        if (Number(result?.success) !== 1 || !Number.isInteger(Number(result?.patient_id)) || Number(result.patient_id) < 1) {
          this.saveError = result?.message || 'Le serveur n’a pas confirmé l’enregistrement du patient.';
          return;
        }
        alert('Patient ajouté avec succès.');
        this.closeFormModal();
        this.currentPage = 1;
        this.loadPatients();
      },
      error: (error: any) => { this.savingPatient = false; this.saveError = error?.error?.message || `Échec de l’ajout (HTTP ${error?.status || 'inconnu'}).`; }
    });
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
