import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription, forkJoin, map, of, switchMap } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { DatePeriod, filterFinanceRows, matchesDatePeriod } from '../shared/date-period';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-packs',
  templateUrl: './packs.component.html',
  styleUrls: ['./packs.component.css']
})
export class PacksComponent implements OnInit, OnDestroy {
  rows: any[] = [];
  filtered: any[] = [];
  search = '';
  centre = '';
  statusFilter = '';
  selectedPeriod: DatePeriod = 'all';
  customStart = '';
  customEnd = '';
  showCustomDates = false;
  loading = false;
  packMetadataAvailable = false;
  message = '';
  loadError = '';
  apiAuthenticated = false;
  apiRole = '';
  patients: any[] = [];
  showPackForm = false;
  packFormError = '';
  packSubmitting = false;
  packMutationsEnabled = false;
  packPaymentMutationsEnabled = false;
  packMode: 'assign' | 'renew' = 'assign';
  packDraft: any = this.emptyPackDraft();
  showPaymentForm = false;
  paymentPack: any = null;
  paymentDraft = { amount: '', payment_method: '' };
  paymentError = '';
  paymentSubmitting = false;
  logo = '';
  photo = '';
  mobileMenuOpen = false;
  private today = new Date();
  private pendingPatientId: number | null = null;

  constructor(private app: AppComponent, private service: ServiceService, private centerContext: AdminCenterContextService, private authState: AuthSessionStateService, private route: ActivatedRoute) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;

  ngOnInit(): void {
    const requestedPatientId = Number(this.route.snapshot.queryParamMap.get('patient_id'));
    this.pendingPatientId = Number.isInteger(requestedPatientId) && requestedPatientId > 0 ? requestedPatientId : null;
    this.authSubscription = this.authState.user$.subscribe(user => {
      if (user) this.onApiAuthenticated(user);
      else this.onApiLoggedOut();
    });
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      const changed = this.centre !== center;
      this.centre = center;
      if (changed && this.apiAuthenticated) { this.load(); this.loadPatients(); }
      else this.applyFilters();
    });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); }

  onCenterFilterChange(value: string): void { this.centre = this.centerContext.setSelectedCentre(value); }

  onApiAuthenticated(user: any): void { this.apiAuthenticated = true; this.apiRole = String(user?.role || ''); this.loadMutationCapabilities(); this.load(); this.loadPatients(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.apiRole = ''; this.packMutationsEnabled = false; this.packPaymentMutationsEnabled = false; this.rows = []; this.filtered = []; this.patients = []; this.packMetadataAvailable = false; this.showPackForm = false; this.message = ''; this.loadError = ''; }

  private loadMutationCapabilities(): void {
    this.packMutationsEnabled = false;
    this.packPaymentMutationsEnabled = false;
    this.service.getMutationCapabilities().subscribe({
      next: (response: any) => {
        if (Number(response?.success) !== 1) return;
        this.packMutationsEnabled = response?.capabilities?.packs === true;
        this.packPaymentMutationsEnabled = response?.capabilities?.packPayments === true;
      },
      error: () => { this.packMutationsEnabled = false; this.packPaymentMutationsEnabled = false; }
    });
  }

  private emptyPackDraft(): any {
    const now = new Date();
    return { patient_id: '', pack_name: '', sessions: 5, pack_price: '', amount: '', started_on: `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`, first_session_planned_at: '', valid_until: '' };
  }
  get selectedDraftPatient(): any | null {
    const id = Number(this.packDraft?.patient_id);
    return this.patients.find(patient => Number(patient.P_id) === id) || null;
  }
  get packPaymentRequiredForDraft(): boolean { return Number(this.packDraft?.amount) > 0; }
  loadPatients(): void {
    const loadPage = (page: number) => this.service.getpatient(this.centre, page, 100, '');
    loadPage(1).pipe(switchMap((first: any) => {
      if (Number(first?.success) !== 1 || !Array.isArray(first?.data)) return of([] as any[]);
      const pageCount = Math.max(1, Math.min(100, Number(first.total_pages) || 1));
      const remaining = Array.from({ length: pageCount - 1 }, (_, index) => loadPage(index + 2));
      return remaining.length
        ? forkJoin(remaining).pipe(map((pages: any[]) => [first, ...pages]))
        : of([first]);
    }), map((pages: any[]) => pages.flatMap((page: any) => Array.isArray(page?.data) ? page.data : [])))
      .subscribe({ next: patients => this.patients = patients, error: () => this.patients = [] });
  }
  openAssignPack(patientId: number | null = this.pendingPatientId): void { this.packMode = 'assign'; this.packDraft = { ...this.emptyPackDraft(), patient_id: patientId ? String(patientId) : '' }; this.packFormError = ''; this.showPackForm = true; }
  openRenewPack(row: any): void { this.packMode = 'renew'; this.packDraft = { ...this.emptyPackDraft(), patient_id: row.patient_id }; this.packFormError = ''; this.showPackForm = true; }
  closePackForm(): void { if (!this.packSubmitting) this.showPackForm = false; }
  submitPack(): void {
    if (!this.packMutationsEnabled || (Number(this.packDraft.amount) > 0 && !this.packPaymentMutationsEnabled)) { this.packFormError = 'Cette opération n’est pas autorisée par le serveur.'; return; }
    const patientId = Number(this.packDraft.patient_id), sessions = Number(this.packDraft.sessions), amount = this.packDraft.amount === '' ? null : Number(this.packDraft.amount);
    const price = this.packDraft.pack_price === '' ? null : Number(this.packDraft.pack_price);
    if (!Number.isInteger(patientId) || patientId < 1 || !Number.isInteger(sessions) || sessions < 1 || sessions > 1000 || (amount !== null && (!Number.isFinite(amount) || amount < 0)) || (price !== null && (!Number.isFinite(price) || price < 0))) { this.packFormError = 'Vérifiez le patient, le nombre de séances et les montants.'; return; }
    if (!this.packDraft.started_on) { this.packFormError = 'La date de début du pack est obligatoire.'; return; }
    if (this.packDraft.valid_until && this.packDraft.valid_until < this.packDraft.started_on) { this.packFormError = 'La date de fin doit suivre la date de début.'; return; }
    this.packSubmitting = true; this.packFormError = '';
    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `pack-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const metadata = { pack_name: this.packDraft.pack_name, pack_price: price, started_on: this.packDraft.started_on, first_session_planned_at: this.packDraft.first_session_planned_at || null, valid_until: this.packDraft.valid_until || null };
    this.service.renewPatientPack(patientId, sessions, amount, requestId, metadata).subscribe({
      next: (res: any) => { this.packSubmitting = false; if (!res?.success) { this.packFormError = res?.message || 'Le serveur n’a pas confirmé l’opération.'; return; } this.showPackForm = false; this.message = this.packMode === 'assign' ? 'Pack attribué et enregistré.' : 'Renouvellement enregistré.'; this.load(); },
      error: (e: any) => { this.packSubmitting = false; this.packFormError = e?.error?.message || 'Échec de l’enregistrement sécurisé.'; }
    });
  }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.service.getPatientPacks().subscribe({
      next: (res: any) => {
        if (Number(res?.success) === 0 || !Array.isArray(res?.data)) {
          this.rows = [];
          this.filtered = [];
          this.packMetadataAvailable = false;
          this.loadError = 'La réponse du service Packs est invalide.';
          this.loading = false;
          return;
        }
        this.rows = res.data;
        this.packMetadataAvailable = res.pack_metadata_available === true || this.rows.some(row => row.metadata_available === true);
        this.applyFilters();
        this.loading = false;
      },
      error: () => {
        this.rows = [];
        this.filtered = [];
        this.packMetadataAvailable = false;
        this.loadError = 'Impossible de charger les packs. Vérifiez le service local et la configuration OHB.';
        this.loading = false;
      }
    });
  }

  applyFilters(): void {
    this.filtered = filterFinanceRows(this.rows.filter(row => this.hasPack(row)), {
      query: this.search,
      center: this.centre,
      centerValue: row => row.centre,
      status: this.statusFilter,
      statusValue: row => row.status,
      period: this.selectedPeriod,
      customStart: this.customStart,
      customEnd: this.customEnd,
      dateValue: row => this.packDate(row),
      searchValues: row => [row.patient_name, row.pack_name, row.card_uid]
    });
  }

  private packDate(row: any): unknown {
    return row.started_on || row.first_session_planned_at || null;
  }

  private inSelectedPeriod(row: any): boolean {
    return matchesDatePeriod(this.packDate(row), this.selectedPeriod, this.customStart, this.customEnd);
  }

  setPeriod(period: DatePeriod): void {
    this.selectedPeriod = period;
    this.showCustomDates = period === 'custom';
    this.applyFilters();
  }

  applyCustomPeriod(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = true;
    this.applyFilters();
  }

  private get kpiRows(): any[] {
    return this.rows.filter(row => this.hasPack(row) && this.inSelectedPeriod(row) &&
      (!this.centre || row.centre === this.centre));
  }

  private get currentRows(): any[] {
    return this.kpiRows.filter(row => String(row.status || '').toLocaleLowerCase('fr') !== 'historique');
  }

  private hasPack(row: any): boolean {
    return row.metadata_available === true;
  }

  get patientsWithPacks(): number {
    return new Set(this.kpiRows.map(row => Number(row.patient_id)).filter(id => id > 0)).size;
  }

  get activePacks(): number {
    return this.currentRows.filter(row => String(row.status || '').toLocaleLowerCase('fr').includes('cours') && Number(row.remaining_sessions) > 0).length;
  }

  get exhaustedPacks(): number {
    return this.currentRows.filter(row => String(row.status || '').toLocaleLowerCase('fr').includes('puis')).length;
  }

  get expiredPacks(): number {
    const today = `${this.today.getFullYear()}-${String(this.today.getMonth() + 1).padStart(2, '0')}-${String(this.today.getDate()).padStart(2, '0')}`;
    return this.currentRows.filter(row => {
      if (!row.valid_until) return false;
      const expiry = String(row.valid_until).slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry < today;
    }).length;
  }

  get sessionsDone(): number | null {
    if (!this.packMetadataAvailable) return null;
    const rows = this.currentRows;
    if (rows.some(row => row.done_sessions === null || row.done_sessions === undefined || row.session_counters_reconciled !== true)) return null;
    return rows.reduce((sum, row) => sum + Number(row.done_sessions), 0);
  }

  get sessionsRemaining(): number | null {
    if (!this.packMetadataAvailable) return null;
    const rows = this.currentRows;
    if (rows.some(row => row.remaining_sessions === null || row.remaining_sessions === undefined || row.session_counters_reconciled !== true)) return null;
    return rows.reduce((sum, row) => sum + Number(row.remaining_sessions), 0);
  }

  canRenew(row: any): boolean {
    return this.hasPack(row) && String(row.status || '').toLocaleLowerCase('fr') !== 'historique'
      && this.rows.find(item => Number(item.patient_id) === Number(row.patient_id) && this.hasPack(item)) === row;
  }

  formatHeaderDate(): string {
    return this.today.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric' });
  }

  formatMoney(value: unknown): string {
    if (value === null || value === undefined || value === '') return 'Indisponible';
    const amount = Number(value);
    return Number.isFinite(amount)
      ? `${new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(amount)} DT`
      : 'Indisponible';
  }

  loadAdmin(): void {
    this.service.getSignladmin(1).subscribe({
      next: (res: any) => {
        const admin = res?.data || (Array.isArray(res) ? res[0] : {}) || {};
        this.logo = admin.logo || '';
        this.photo = admin.img || admin.photo || '';
      },
      error: () => { this.logo = ''; this.photo = ''; }
    });
  }

  toggleMobileMenu(): void { this.mobileMenuOpen = !this.mobileMenuOpen; }
  closeMobileMenu(): void { this.mobileMenuOpen = false; }

  renew(row: any): void {
    this.openRenewPack(row);
  }

  openPayment(row: any): void {
    if (!this.packPaymentMutationsEnabled || !['admin','finance'].includes(this.apiRole)
      || !row?.pack_id || row?.metadata_available !== true || row?.pack_price === null || row?.pack_price === undefined) return;
    this.paymentPack = row;
    this.paymentDraft = { amount: '', payment_method: '' };
    this.paymentError = '';
    this.showPaymentForm = true;
  }

  closePayment(): void {
    if (this.paymentSubmitting) return;
    this.showPaymentForm = false;
    this.paymentPack = null;
    this.paymentError = '';
  }

  savePayment(): void {
    if (!this.packPaymentMutationsEnabled || !['admin','finance'].includes(this.apiRole)) {
      this.paymentError = 'Les paiements restent suspendus jusqu’à l’activation sécurisée des écritures.';
      return;
    }
    const amount = Number(this.paymentDraft.amount);
    const price = Number(this.paymentPack?.pack_price);
    const paid = Number(this.paymentPack?.amount_paid);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(price) || !Number.isFinite(paid) || paid + amount > price + 0.000001) {
      this.paymentError = 'Saisissez un montant positif qui ne dépasse pas le solde documenté du pack.';
      return;
    }
    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `pack-payment-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.paymentSubmitting = true;
    this.paymentError = '';
    this.service.recordPackPayment({
      pack_id: Number(this.paymentPack.pack_id),
      amount: amount.toFixed(3),
      payment_method: this.paymentDraft.payment_method.trim(),
      request_id: requestId
    }).subscribe({
      next: (result: any) => {
        this.paymentSubmitting = false;
        if (Number(result?.success) !== 1) {
          this.paymentError = result?.message || 'Le serveur n’a pas confirmé le paiement.';
          return;
        }
        this.showPaymentForm = false;
        this.paymentPack = null;
        this.message = result?.duplicate ? 'Ce paiement avait déjà été enregistré.' : 'Paiement enregistré et audité.';
        this.load();
      },
      error: (error: any) => {
        this.paymentSubmitting = false;
        this.paymentError = error?.error?.message || `Échec du paiement (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }
}
