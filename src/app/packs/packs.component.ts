import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription, forkJoin, map, of, switchMap } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { DatePeriod, filterFinanceRows, matchesDatePeriod } from '../shared/date-period';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';
import { ActivatedRoute, Router } from '@angular/router';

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
  hasLoadedValidData = false;
  packMetadataAvailable = false;
  message = '';
  loadError = '';
  apiAuthenticated = false;
  patients: any[] = [];
  patientSearch = '';
  rfidCardsEnabled = false;
  activeCardUid = '';
  showPackForm = false;
  packFormError = '';
  packSubmitting = false;
  packMutationsEnabled = false;
  packPaymentMutationsEnabled = false;
  packMode: 'assign' | 'renew' = 'assign';
  packDraft: any = this.emptyPackDraft();
  renewalBase: { planned: number | null; completed: number | null; remaining: number | null } | null = null;
  showPaymentForm = false;
  paymentPack: any = null;
  paymentDraft = { amount: '', payment_method: '' };
  readonly paymentMethods = [
    { value: 'cash', label: 'Espèces' },
    { value: 'cheque', label: 'Chèque' },
    { value: 'transfer', label: 'Virement' },
    { value: 'card', label: 'Carte bancaire' }
  ];
  paymentError = '';
  paymentSubmitting = false;
  logo = '';
  photo = '';
  mobileMenuOpen = false;
  private today = new Date();
  private pendingPatientId: number | null = null;
  private activePackRequestId: string | null = null;
  private cardOptionsSequence = 0;

  constructor(private app: AppComponent, private service: ServiceService, private centerContext: AdminCenterContextService, private authState: AuthSessionStateService, private route: ActivatedRoute, private router: Router, private popup: AdminPopupService) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  private patientRefreshSubscription?: Subscription;

  ngOnInit(): void {
    const requestedPatientId = Number(this.route.snapshot.queryParamMap.get('patient_id'));
    this.pendingPatientId = Number.isInteger(requestedPatientId) && requestedPatientId > 0 ? requestedPatientId : null;
    this.authSubscription = this.authState.user$.subscribe(user => {
      if (user) this.onApiAuthenticated(user);
      else this.onApiLoggedOut();
    });
    this.patientRefreshSubscription = this.service.patientDataRefresh$.subscribe(() => {
      if (this.apiAuthenticated) { this.load(); this.loadPatients(); }
    });
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      const changed = this.centre !== center;
      this.centre = center;
      if (changed && this.apiAuthenticated) { this.load(); this.loadPatients(); }
      else this.applyFilters();
    });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); this.patientRefreshSubscription?.unsubscribe(); }

  onCenterFilterChange(value: string): void { this.centre = this.centerContext.setSelectedCentre(value); }

  onApiAuthenticated(_user: any): void { this.apiAuthenticated = true; this.loadMutationCapabilities(); this.load(); this.loadPatients(); }
  onApiLoggedOut(): void { this.detailPack = null; this.apiAuthenticated = false; this.packMutationsEnabled = false; this.packPaymentMutationsEnabled = false; this.rfidCardsEnabled = false; this.rows = []; this.filtered = []; this.patients = []; this.packMetadataAvailable = false; this.hasLoadedValidData = false; this.showPackForm = false; this.message = ''; this.loadError = ''; }

  private loadMutationCapabilities(): void {
    this.packMutationsEnabled = false;
    this.packPaymentMutationsEnabled = false;
    this.rfidCardsEnabled = false;
    this.service.getMutationCapabilities().subscribe({
      next: (response: any) => {
        if (Number(response?.success) !== 1) return;
        this.packMutationsEnabled = response?.capabilities?.packs === true;
        this.packPaymentMutationsEnabled = response?.capabilities?.packPayments === true;
        this.rfidCardsEnabled = response?.capabilities?.rfidCards === true;
      },
      error: () => { this.packMutationsEnabled = false; this.packPaymentMutationsEnabled = false; this.rfidCardsEnabled = false; }
    });
  }

  private emptyPackDraft(): any {
    const now = new Date();
    return { patient_id: '', pack_name: '', sessions: 5, pack_price: '', amount: '', card_uid: '', started_on: `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`, first_session_planned_at: '', valid_until: '' };
  }
  get selectedDraftPatient(): any | null {
    const id = Number(this.packDraft?.patient_id);
    return this.patients.find(patient => Number(patient.P_id) === id) || null;
  }
  get filteredPatientsForPack(): any[] {
    const query = this.patientSearch.trim().toLocaleLowerCase('fr');
    return this.patients.filter(patient => !query || [patient.P_nom, patient.P_prenom, patient.P_tel]
      .some(value => String(value ?? '').toLocaleLowerCase('fr').includes(query)));
  }
  onPackPatientChanged(): void {
    const sequence = ++this.cardOptionsSequence;
    this.activeCardUid = '';
    this.packDraft.card_uid = '';
    const patientId = Number(this.packDraft.patient_id);
    if (!this.rfidCardsEnabled || !Number.isInteger(patientId) || patientId < 1) return;
    this.service.getRfidCardOptions(patientId).subscribe({
      next: (result: any) => {
        if (sequence !== this.cardOptionsSequence || Number(this.packDraft.patient_id) !== patientId) return;
        this.activeCardUid = result?.success === 1 && result?.current_card?.active === true
          ? String(result.current_card.card_uid || '') : '';
      },
      error: () => { if (sequence === this.cardOptionsSequence) this.activeCardUid = ''; }
    });
  }
  get packPaymentRequiredForDraft(): boolean { return Number(this.packDraft?.amount) > 0; }
  get remainingToPayForDraft(): string {
    if (this.packDraft?.pack_price === '' || this.packDraft?.pack_price === null || this.packDraft?.pack_price === undefined
      || this.packDraft?.amount === '' || this.packDraft?.amount === null || this.packDraft?.amount === undefined) return '—';
    const price=Number(this.packDraft.pack_price), paid=Number(this.packDraft.amount);
    if(!Number.isFinite(price)||!Number.isFinite(paid))return '—';
    return this.formatMoney(Math.max(0,price-paid));
  }
  get renewalRemainingPreview(): number | null {
    const sessions = Number(this.packDraft?.sessions);
    return Number.isInteger(sessions) && sessions > 0 ? sessions : null;
  }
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
  openAssignPack(patientId: number | null = this.pendingPatientId): void { this.packMode = 'assign'; this.renewalBase = null; this.patientSearch = ''; this.activePackRequestId = null; this.activeCardUid = ''; this.packDraft = { ...this.emptyPackDraft(), patient_id: patientId ? String(patientId) : '' }; this.packFormError = ''; this.showPackForm = true; if (patientId) this.onPackPatientChanged(); }
  openRenewPack(row: any): void {
    this.packMode = 'renew';
    const countOrUnknown = (value: any): number | null => {
      if (value === null || value === undefined || value === '') return null;
      const parsed = Number(value);
      return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
    };
    this.renewalBase = {
      planned: countOrUnknown(row?.sessions_added ?? row?.sessions_total),
      completed: countOrUnknown(row?.done_sessions ?? row?.sessions_completed),
      remaining: countOrUnknown(row?.remaining_sessions ?? row?.pack_remaining)
    };
    this.patientSearch = ''; this.activePackRequestId = null; this.activeCardUid = '';
    this.packDraft = { ...this.emptyPackDraft(), patient_id: row.patient_id };
    this.packFormError = ''; this.showPackForm = true; this.onPackPatientChanged();
  }
  closePackForm(): void { if (!this.packSubmitting) { this.showPackForm = false; this.activePackRequestId = null; this.patientSearch = ''; this.activeCardUid = ''; this.renewalBase = null; } }
  submitPack(): void {
    if (!this.packMutationsEnabled || (Number(this.packDraft.amount) > 0 && !this.packPaymentMutationsEnabled)) { this.packFormError = 'Cette opération n’est pas autorisée par le serveur.'; return; }
    const patientId = Number(this.packDraft.patient_id), sessions = Number(this.packDraft.sessions), amount = this.packDraft.amount === '' ? null : Number(this.packDraft.amount);
    const cardUid = this.activeCardUid ? '' : String(this.packDraft.card_uid || '').trim();
    if (cardUid && !this.rfidCardsEnabled) { this.packFormError = 'La gestion des cartes n’est pas autorisée par le serveur.'; return; }
    const price = this.packDraft.pack_price === '' ? null : Number(this.packDraft.pack_price);
    if (!Number.isInteger(patientId) || patientId < 1 || !Number.isInteger(sessions) || sessions < 1 || sessions > 1000 || (amount !== null && (!Number.isFinite(amount) || amount < 0)) || (price !== null && (!Number.isFinite(price) || price < 0))) { this.packFormError = 'Vérifiez le patient, le nombre de séances et les montants.'; return; }
    if (!this.packDraft.started_on) { this.packFormError = 'La date de début du pack est obligatoire.'; return; }
    if (!String(this.packDraft.pack_name || '').trim()) { this.packFormError = 'Le nom du pack est obligatoire.'; return; }
    if (this.packDraft.pack_price === '' || amount === null) { this.packFormError = 'Le prix et le montant payé sont obligatoires.'; return; }
    if (amount > Number(price)) { this.packFormError = 'Le montant payé ne peut pas dépasser le prix du pack.'; return; }
    if (this.packDraft.valid_until && this.packDraft.valid_until < this.packDraft.started_on) { this.packFormError = 'La date de fin doit suivre la date de début.'; return; }
    this.packSubmitting = true; this.packFormError = '';
    if (!this.activePackRequestId) this.activePackRequestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `pack-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const requestId = this.activePackRequestId;
    const metadata = { pack_name: this.packDraft.pack_name, pack_price: price, started_on: this.packDraft.started_on, first_session_planned_at: this.packDraft.first_session_planned_at || null, valid_until: this.packDraft.valid_until || null, card_uid: cardUid || null };
    this.service.renewPatientPack(patientId, sessions, amount, requestId, metadata).subscribe({
      next: (res: any) => { this.packSubmitting = false; if (!res?.success) { this.packFormError = res?.message || 'Le serveur n’a pas confirmé l’opération.'; return; } this.activePackRequestId = null; this.showPackForm = false; this.message = res?.duplicate ? 'Ce pack avait déjà été enregistré.' : this.packMode === 'assign' ? 'Pack attribué et enregistré.' : 'Renouvellement enregistré.'; this.load(); },
      error: (e: any) => { this.packSubmitting = false; this.packFormError = e?.error?.message || 'Échec de l’enregistrement sécurisé.'; }
    });
  }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.service.getPatientPacks().subscribe({
      next: (res: any) => {
        if (Number(res?.success) === 0 || !Array.isArray(res?.data)) {
          this.loadError = 'La réponse du service Packs est invalide.';
          this.popup.notify(this.loadError, 'error', 'Chargement des packs');
          this.loading = false;
          return;
        }
        this.rows = res.data;
        this.hasLoadedValidData = true;
        this.packMetadataAvailable = this.rows.some(row => this.hasPack(row));
        this.applyFilters();
        this.loading = false;
      },
      error: () => {
        this.loadError = 'Impossible de charger les packs. Vérifiez le service local et la configuration OHB.';
        this.popup.notify(this.loadError, 'error', 'Chargement des packs');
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
    const query = this.search.trim().toLocaleLowerCase('fr');
    return this.rows.filter(row => this.hasPack(row) && row.pack_session_tracking === true && this.inSelectedPeriod(row) &&
      (!this.centre || row.centre === this.centre) &&
      (!this.statusFilter || String(row.status || '') === this.statusFilter) &&
      (!query || [row.patient_name, row.pack_name, row.card_uid, row.patient_id]
        .some(value => String(value ?? '').toLocaleLowerCase('fr').includes(query))));
  }
  get trackedPacksCount(): number { return this.kpiRows.length; }

  private get currentRows(): any[] {
    return this.kpiRows.filter(row => String(row.status || '').toLocaleLowerCase('fr') !== 'historique');
  }

  private hasPack(row: any): boolean {
    return row.metadata_available === true
      && row.pack_session_tracking === true
      && String(row.record_origin || '') === 'entered';
  }

  get patientsWithPacks(): number {
    return new Set(this.kpiRows.map(row => Number(row.patient_id)).filter(id => id > 0)).size;
  }

  get activePacks(): number {
    return this.currentRows.filter(row => String(row.status || '').toLocaleLowerCase('fr') === 'en cours' && Number(row.remaining_sessions) > 0).length;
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
    return this.kpiRows.reduce((sum, row) => sum + Number(row.sessions_completed || 0), 0);
  }

  get sessionsPlanned(): number | null {
    return this.kpiRows.reduce((sum, row) => sum + Number(row.sessions_total || 0), 0);
  }

  get sessionsRemaining(): number | null {
    return this.kpiRows.reduce((sum, row) => sum + Math.max(0, Number(row.sessions_total || 0) - Number(row.sessions_completed || 0)), 0);
  }

  get documentedPaidSubtotal(): number | null {
    const rows = this.kpiRows;
    if (rows.some(row => row.financial_values_visible !== true)) return null;
    if (!rows.length) return null;
    if (rows.some(row => row.payment_ledger_total === null || row.payment_ledger_total === undefined)) return null;
    return rows.reduce((sum, row) => sum + Number(row.payment_ledger_total), 0);
  }

  get documentedPaidKpi(): string {
    if (this.kpiRows.some(row => row.financial_values_visible !== true)) return 'Non accessible';
    if (!this.kpiRows.length) return this.formatMoney(0);
    if (this.kpiRows.some(row => row.payment_ledger_total === null || row.payment_ledger_total === undefined)) return '—';
    return this.formatMoney(this.documentedPaidSubtotal);
  }

  get unknownPaidAmounts(): number | null {
    const rows = this.currentRows;
    if (rows.some(row => row.financial_values_visible !== true)) return null;
    return rows.filter(row => row.amount_paid_status === 'unknown').length;
  }

  canRenew(row: any): boolean {
    const today = `${this.today.getFullYear()}-${String(this.today.getMonth()+1).padStart(2,'0')}-${String(this.today.getDate()).padStart(2,'0')}`;
    const stillValid = Number(row?.remaining_sessions) > 0
      && (!row?.started_on || String(row.started_on).slice(0,10) <= today)
      && (!row?.valid_until || String(row.valid_until).slice(0,10) >= today);
    return !stillValid && row?.pack_session_tracking === true && this.hasPack(row) && String(row.status || '').toLocaleLowerCase('fr') !== 'historique'
      && this.rows.find(item => Number(item.patient_id) === Number(row.patient_id) && this.hasPack(item)) === row;
  }

  formatHeaderDate(): string {
    return this.today.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric' });
  }

  formatMoney(value: unknown, visible = true): string {
    if (!visible) return 'Non accessible';
    if (value === null || value === undefined || value === '') return '—';
    const amount = Number(value);
    return Number.isFinite(amount)
      ? `${new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(amount)} DT`
      : 'Indisponible';
  }


  deletingPack = false;

  async deletePack(row: any): Promise<void> {
    if (!this.packMutationsEnabled || this.deletingPack || !row?.pack_id) return;

    const completed = Math.max(0, Number(row.sessions_completed ?? row.done_sessions ?? 0));
    const total = Math.max(completed, Number(row.sessions_total ?? row.sessions_added ?? 0));
    const remaining = Math.max(0, total - completed);
    const paid = this.formatMoney(row.amount_paid, row.financial_values_visible === true);
    const confirmed = await this.popup.confirm(
      `Confirmez l\u2019annulation du pack \u00ab ${row.display_pack_name || row.pack_name || 'Pack OHB'} \u00bb de ${row.patient_name || 'ce patient'} (${completed} s\u00e9ance(s) effectu\u00e9e(s), ${remaining} restante(s)). Les s\u00e9ances effectu\u00e9es et les validations RFID/Rendez-vous seront conserv\u00e9es; seules les s\u00e9ances non r\u00e9alis\u00e9es seront retir\u00e9es du quota. Les paiements confirm\u00e9s (${paid}) seront annul\u00e9s dans la comptabilit\u00e9, sans remboursement bancaire automatique.`,
      'Annuler le pack',
      'Confirmer l\u2019annulation'
    );

    if (!confirmed || this.deletingPack) return;

    this.deletingPack = true;
    this.message = '';
    this.loadError = '';
    this.service.deletePatientPack(Number(row.pack_id)).subscribe({
      next: (res: any) => {
        this.deletingPack = false;
        if (Number(res?.success) !== 1) {
          this.popup.notify(res?.message || 'Annulation impossible.', 'error', 'Annulation du pack');
          return;
        }
        this.detailPack = null;
        this.rows = this.rows.filter(item => Number(item.pack_id) !== Number(row.pack_id));
        this.packMetadataAvailable = this.rows.some(item => this.hasPack(item));
        this.applyFilters();
        this.popup.notify('Pack annul\u00e9. Les s\u00e9ances effectu\u00e9es et validations sont conserv\u00e9es.', 'success', 'Pack annul\u00e9');
        this.service.notifyPatientDataChanged();
      },
      error: (err: any) => {
        this.deletingPack = false;
        this.popup.notify(err?.error?.message || 'Impossible d\u2019annuler ce pack.', 'error', 'Annulation du pack');
      }
    });
  }
  detailPack: any = null;
  openPackDetails(row: any): void { if (row?.pack_id) this.detailPack = row; }
  closePackDetails(): void { this.detailPack = null; }
  renewHint(row: any): string {
    if (!this.packMutationsEnabled) return 'Renouvellement non autorise';
    if (this.canRenew(row)) return 'Renouveler le pack';
    return 'Renouvellement indisponible : pack actif ou non eligible';
  }
  viewPatient(row: any): void {
    const patientId = Number(row?.patient_id);
    if (!Number.isInteger(patientId) || patientId < 1) return;
    void this.router.navigate(['/patient'], { queryParams: { patient_id: patientId } });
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

  packBalance(row: any): number | null {
    if (!row || row.financial_values_visible !== true) return null;
    if ([row.pack_price, row.amount_paid].some(v => v === null || v === undefined || v === '')) return null;
    const price = Number(row.pack_price), paid = Number(row.amount_paid);
    if (!Number.isFinite(price) || !Number.isFinite(paid) || price < 0 || paid < 0 || paid > price + 0.000001) return null;
    return Math.max(0, Math.round((price-paid)*1000)/1000);
  }
  packPaymentStatus(row: any): string {
    const balance = this.packBalance(row);
    return balance === null ? 'Indisponible' : balance === 0 ? 'Payé' : Number(row.amount_paid) > 0 ? 'Partiellement payé' : 'Impayé';
  }
  packPaymentClass(row: any): string {
    const balance = this.packBalance(row);
    return balance === null ? 'unknown' : balance === 0 ? 'paid' : Number(row.amount_paid) > 0 ? 'partial' : 'unpaid';
  }
  canPayPack(row: any): boolean {
    const balance = this.packBalance(row);
    return this.packPaymentMutationsEnabled && !!row?.pack_id && row?.metadata_available === true && balance !== null && balance > 0;
  }

  openPayment(row: any): void {
    if (!this.canPayPack(row)) return;
    if (!this.packPaymentMutationsEnabled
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
    if (this.paymentSubmitting || !this.canPayPack(this.paymentPack)) return;
    if (!this.packPaymentMutationsEnabled) {
      this.paymentError = 'Les paiements restent suspendus jusqu’à l’activation sécurisée des écritures.';
      return;
    }
    if (!this.paymentDraft.payment_method) { this.paymentError = 'Sélectionnez un moyen de paiement.'; return; }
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
        this.popup.notify(this.message, 'success', 'Paiement du pack');
        this.load();
      },
      error: (error: any) => {
        this.paymentSubmitting = false;
        this.paymentError = error?.error?.message || `Échec du paiement (HTTP ${error?.status || 'inconnu'}).`;
        this.popup.notify(this.paymentError, 'error', 'Paiement du pack');
      }
    });
  }
}
