import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { ServiceService } from '../model/service.service';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService, ApiSessionUser } from '../shared/auth-session-state.service';

interface CashClosure {
  id: number;
  closure_date: string;
  centre: string;
  responsible_user_id?: number | null;
  responsible_name?: string | null;
  opening_balance?: number | string | null;
  cash_receipts?: number | string | null;
  total_receipts?: number | string | null;
  cash_expenses?: number | string | null;
  total_expenses?: number | string | null;
  actual_balance?: number | string | null;
  expected_balance?: number | string | null;
  difference?: number | string | null;
  difference_amount?: number | string | null;
  created_by_user_id?: number | null;
  status: 'draft' | 'validated' | string;
  notes?: string | null;
  correction_version?: number;
  version?: number;
}

interface CashSummary {
  closure_date?: string;
  centre?: string;
  opening_balance?: number | string | null;
  cash_receipts?: number | string | null;
  cheque_receipts?: number | string | null;
  transfer_receipts?: number | string | null;
  card_receipts?: number | string | null;
  unknown_receipts?: number | string | null;
  cash_expenses?: number | string | null;
  cheque_expenses?: number | string | null;
  transfer_expenses?: number | string | null;
  card_expenses?: number | string | null;
  unknown_expenses?: number | string | null;
  pending_receipts?: number | string | null;
  pending_expenses?: number | string | null;
  total_receipts?: number | string | null;
  total_expenses?: number | string | null;
  unknown_status_receipts?: number | string | null;
  unknown_status_expenses?: number | string | null;
  classification_complete?: boolean | null;
  unclassified_count?: number | null;
  cash_adjustments?: number | string | null;
  expected_balance?: number | string | null;
  actual_balance?: number | string | null;
  difference?: number | string | null;
  responsible_user_id?: number | null;
  closure?: CashClosure | null;
  unclassified_expenses?: UnclassifiedExpense[];
  unclassified_receipts?: UnclassifiedReceipt[];
}

interface UnclassifiedReceipt {
  id: number;
  source: string;
  centre: string;
  effective_date: string;
  amount: number | string;
  payment_method?: string | null;
  payment_state: string;
}

interface UnclassifiedExpense {
  id: number;
  centre: string;
  effective_date: string;
  amount: number | string;
  description?: string | null;
  supplier?: string | null;
  invoice_number?: string | null;
  expense_type?: string | null;
  payment_state: 'unknown' | 'pending' | 'confirmed' | string;
}

@Component({
  selector: 'app-cash-closure',
  templateUrl: './cash-closure.component.html',
  styleUrls: ['./cash-closure.component.css']
})
export class CashClosureComponent implements OnInit, OnDestroy {
  readonly centres = ['Tunis', 'Sousse', 'Sfax'];
  readonly kpiItems = [
    { key: 'opening_balance', label: "Solde d'ouverture", tone: 'blue', icon: 'safe' },
    { key: 'cash_receipts', label: 'Encaissements espèces', tone: 'teal', icon: 'cash-in' },
    { key: 'cash_expenses', label: 'Dépenses espèces', tone: 'orange', icon: 'cash-out' },
    { key: 'expected_balance', label: 'Solde attendu en caisse', tone: 'violet', icon: 'wallet' },
    { key: 'actual_balance', label: 'Solde réel en caisse', tone: 'green', icon: 'coins' },
    { key: 'difference', label: 'Écart de caisse', tone: 'red', icon: 'scale' }
  ];

  user: ApiSessionUser | null = null;
  authenticated = false;
  loading = false;
  saving = false;
  unavailable = false;
  summaryLoading = false;
  error = '';
  notice = '';
  closures: CashClosure[] = [];
  stats: Record<string, unknown> | null = null;
  selectedClosure: CashClosure | null = null;
  selectedDetails: CashSummary | null = null;
  detailsLoading = false;
  dailySummary: CashSummary | null = null;
  showForm = false;
  editing: CashClosure | null = null;
  formError = '';
  searchDate = this.today();
  centreFilter = '';
  responsibleFilter = '';
  statusFilter = '';
  formDraft = this.emptyDraft();
  readonly paymentMethods = [
    { value: 'cash', label: 'Espèces' },
    { value: 'cheque', label: 'Chèque' },
    { value: 'transfer', label: 'Virement' },
    { value: 'card', label: 'Carte' }
  ];
  expenseClassification: Record<number, { method: string; state: string }> = {};
  classifyingExpenseId: number | null = null;
  canWriteClosure = false;
  canConfirmClosure = false;
  canClassifyLegacyExpense = false;
  canConfirmLegacyExpense = false;
  private capabilitiesSubscription?: Subscription;

  private authSubscription?: Subscription;
  private centreSubscription?: Subscription;
  private summarySubscription?: Subscription;

  constructor(
    private service: ServiceService,
    private centreContext: AdminCenterContextService,
    private authState: AuthSessionStateService
  ) {}

  ngOnInit(): void {
    this.capabilitiesSubscription = this.service.getMutationCapabilities().subscribe({
      next: response => {
        const capabilities = response?.capabilities || {};
        this.canWriteClosure = capabilities['cashClosures'] === true;
        this.canConfirmClosure = capabilities['cashClosuresConfirm'] === true;
        this.canClassifyLegacyExpense = capabilities['financeLegacy'] === true;
        this.canConfirmLegacyExpense = capabilities['financeLedgerConfirm'] === true;
      },
      error: () => {
        this.canWriteClosure = false;
        this.canConfirmClosure = false;
        this.canClassifyLegacyExpense = false;
        this.canConfirmLegacyExpense = false;
      }
    });
    this.authSubscription = this.authState.user$.subscribe(user => {
      this.user = user;
      this.authenticated = !!user;
      if (user) this.load();
      else {
        this.closures = [];
        this.stats = null;
        this.selectedClosure = null;
        this.selectedDetails = null;
      }
    });
    this.centreSubscription = this.centreContext.selectedCentre$.subscribe(centre => {
      this.centreFilter = centre;
      if (this.authenticated) this.load();
    });
  }

  ngOnDestroy(): void {
    this.authSubscription?.unsubscribe();
    this.centreSubscription?.unsubscribe();
    this.summarySubscription?.unsubscribe();
    this.capabilitiesSubscription?.unsubscribe();
  }

  get allowedCentres(): string[] {
    const scope = this.user?.centre_scope;
    return scope && this.centres.includes(scope) ? [scope] : this.centres;
  }

  get responsibleOptions(): Array<{ id: string; name: string }> {
    const seen = new Map<string, string>();
    this.closures.forEach(row => {
      const id = row.responsible_user_id || row.created_by_user_id;
      if (id) seen.set(String(id), row.responsible_name || `Compte ${id}`);
    });
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }

  get expectedForDraft(): number | null {
    if (!this.classificationComplete) return null;
    const opening = this.numeric(this.formDraft.opening_balance);
    const summaryOpening = this.numeric(this.dailySummary?.opening_balance);
    return opening !== null && summaryOpening !== null && opening === summaryOpening
      ? this.numeric(this.dailySummary?.expected_balance)
      : null;
  }

  get varianceForDraft(): number | null {
    const actual = this.numeric(this.formDraft.actual_cash_balance);
    const summaryActual = this.numeric(this.dailySummary?.actual_balance ?? this.dailySummary?.closure?.actual_balance);
    const summaryDifference = this.numeric(this.dailySummary?.difference ?? this.dailySummary?.closure?.difference ?? this.dailySummary?.closure?.difference_amount);
    return actual !== null && summaryActual !== null && actual === summaryActual
      ? summaryDifference
      : null;
  }

  get classificationComplete(): boolean {
    return this.dailySummary?.classification_complete === true && this.numeric(this.dailySummary?.unclassified_count) === 0;
  }

  load(): void {
    if (!this.authenticated) return;
    this.loading = true;
    this.error = '';
    this.unavailable = false;
    const filters: Record<string, string> = {};
    if (this.searchDate) filters['date'] = this.searchDate;
    if (this.centreFilter) filters['centre'] = this.centreFilter;
    if (this.responsibleFilter) filters['responsible_user_id'] = this.responsibleFilter;
    if (this.statusFilter) filters['status'] = this.statusFilter;

    let pending = 3;
    const done = () => { if (--pending === 0) this.loading = false; };
    this.service.getCashClosures(filters).subscribe({
      next: response => {
        if (Number(response?.success) !== 1) { this.error = response?.message || 'Le serveur n’a pas retourné l’historique.'; this.unavailable = true; }
        else this.closures = Array.isArray(response?.data) ? response.data : (Array.isArray(response?.items) ? response.items : []);
        done();
      },
      error: error => { this.error = this.errorMessage(error); this.unavailable = true; this.closures = []; done(); }
    });
    this.service.getCashClosureStats(filters).subscribe({
      next: response => {
        if (Number(response?.success) === 1) this.stats = response?.data || null;
        else { this.stats = null; if (!this.error) this.error = response?.message || 'Les indicateurs sont indisponibles.'; }
        done();
      },
      error: error => { this.stats = null; if (!this.error) this.error = this.errorMessage(error); this.unavailable = true; done(); }
    });
    this.loadDailySummary(this.searchDate, this.centreFilter);
  }

  loadDailySummary(date: string, centre: string): void {
    this.summarySubscription?.unsubscribe();
    this.dailySummary = null;
    if (!this.authenticated || !date) { this.summaryLoading = false; return; }
    this.summaryLoading = true;
    this.summarySubscription = this.service.getCashClosureSummary({ date, centre: centre || '' }).subscribe({
      next: response => {
        this.dailySummary = Number(response?.success) === 1 ? (response?.data || null) : null;
        this.expenseClassification = {};
        (this.dailySummary?.unclassified_expenses || []).forEach(expense => {
          this.expenseClassification[expense.id] = { method: '', state: expense.payment_state === 'unknown' ? '' : expense.payment_state };
        });
        this.summaryLoading = false;
      },
      error: () => { this.dailySummary = null; this.summaryLoading = false; }
    });
  }

  applyFilters(): void { this.selectedClosure = null; this.selectedDetails = null; this.load(); }
  history(): void { document.getElementById('cash-closure-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  resetFilters(): void {
    this.searchDate = this.today();
    this.centreFilter = this.centreContext.selectedCentre;
    this.responsibleFilter = '';
    this.statusFilter = '';
    this.applyFilters();
  }

  onFilterCentreChanged(): void {
    this.centreContext.setSelectedCentre(this.centreFilter);
    this.applyFilters();
  }

  openCreate(): void {
    if (!this.authenticated || this.saving || !this.canWriteClosure) return;
    const existing = this.dailySummary?.closure;
    if (existing) { this.openEdit(existing); return; }
    this.editing = null;
    this.formError = '';
    this.formDraft = {
      centre: this.centreFilter || (this.user?.centre_scope || ''),
      closure_date: this.searchDate || this.today(),
      opening_balance: '', actual_cash_balance: '', observations: ''
    };
    this.showForm = true;
    this.loadDailySummary(this.formDraft.closure_date, this.formDraft.centre);
  }

  openEdit(row: CashClosure): void {
    if (!this.authenticated || this.saving || !this.canWriteClosure) return;
    if (row.status === 'validated' && !this.canConfirmClosure) return;
    this.editing = row;
    this.formError = '';
    this.formDraft = {
      centre: row.centre,
      closure_date: row.closure_date,
      opening_balance: row.opening_balance == null ? '' : String(row.opening_balance),
      actual_cash_balance: row.actual_balance == null ? '' : String(row.actual_balance),
      observations: row.notes || ''
    };
    this.showForm = true;
    this.loadDailySummary(this.formDraft.closure_date, this.formDraft.centre);
  }

  closeForm(): void { if (!this.saving) this.showForm = false; }
  refreshDraftSummary(): void { this.loadDailySummary(this.formDraft.closure_date, this.formDraft.centre); }

  saveDraft(): void { this.submit('draft'); }
  validateClosure(): void { this.submit('validated'); }

  private submit(targetStatus: 'draft' | 'validated'): void {
    if (this.saving || !this.authenticated) return;
    if (!this.canWriteClosure) { this.formError = 'Votre compte ne dispose pas de la capacité de modification des clôtures.'; return; }
    if (targetStatus === 'validated' && !this.canConfirmClosure) { this.formError = 'Votre compte ne dispose pas de la capacité de validation des clôtures.'; return; }
    if (!this.editing && this.dailySummary?.closure) {
      this.formError = 'Une clôture existe déjà pour ce centre et cette journée. Ouvrez-la pour la corriger.';
      return;
    }
    if (targetStatus === 'validated' && !this.classificationComplete) {
      this.formError = 'La classification des opérations est incomplète. Corrigez les opérations non classées avant de valider la clôture.';
      return;
    }
    if (!this.formDraft.closure_date || !this.allowedCentres.includes(this.formDraft.centre)
      || this.numeric(this.formDraft.opening_balance) === null
      || (targetStatus === 'validated' && this.numeric(this.formDraft.actual_cash_balance) === null)) {
      this.formError = targetStatus === 'validated'
        ? 'Renseignez le centre, la date, le solde d’ouverture et le montant réel compté.'
        : 'Renseignez un centre, une date et un solde d’ouverture.';
      return;
    }
    if (this.editing && this.numeric(this.editing.correction_version ?? this.editing.version) === null) {
      this.formError = 'La version de cette clôture est absente. Actualisez l’historique avant de la modifier.';
      return;
    }
    this.saving = true;
    this.formError = '';
    this.notice = '';
    const isCorrection = !!this.editing && this.editing.status === 'validated';
    const request: Record<string, unknown> = {
      action: this.editing ? (isCorrection ? 'correct' : 'update') : 'create',
      centre: this.formDraft.centre,
      closure_date: this.formDraft.closure_date,
      opening_balance: this.numeric(this.formDraft.opening_balance),
      actual_balance: this.numeric(this.formDraft.actual_cash_balance),
      cash_adjustments: this.dailySummary?.cash_adjustments ?? null,
      notes: this.formDraft.observations.trim() || null,
      request_id: this.requestId()
    };
    if (this.editing) {
      request['id'] = this.editing.id;
      request['expected_version'] = this.editing.correction_version ?? this.editing.version ?? null;
    }

    this.service.mutateCashClosure(request).subscribe({
      next: response => {
        if (Number(response?.success) !== 1) { this.saving = false; this.formError = response?.message || 'Enregistrement refusé par le serveur.'; return; }
        const result = response?.data || response;
        const id = Number(result?.id || response?.id || this.editing?.id);
        if (targetStatus === 'validated' && !isCorrection && response?.status !== 'validated' && result?.status !== 'validated') {
          if (!Number.isFinite(id) || id <= 0) { this.finishSave('La clôture a été enregistrée en brouillon. Son identifiant manque pour la validation.'); return; }
          const version = this.numeric(result?.correction_version ?? result?.version ?? this.editing?.correction_version);
          if (version === null) { this.finishSave('Le brouillon a été enregistré, mais sa version manque pour le valider. Actualisez l’historique puis validez-le.'); return; }
          this.service.mutateCashClosure({
            action: 'validate', id, expected_version: version,
            centre: this.formDraft.centre,
            closure_date: this.formDraft.closure_date,
            request_id: this.requestId()
          }).subscribe({
            next: validation => {
              if (Number(validation?.success) !== 1) { this.finishSave(validation?.message || 'Le brouillon est enregistré, mais la validation a été refusée.'); return; }
              this.finishSave(validation?.message || 'Clôture validée.');
            },
            error: error => this.finishSave(`Le brouillon est enregistré, mais la validation a échoué : ${this.errorMessage(error)}`)
          });
          return;
        }
        this.finishSave(response?.message || (isCorrection || targetStatus === 'validated' ? 'Clôture validée.' : 'Brouillon enregistré.'));
      },
      error: error => { this.saving = false; this.formError = this.errorMessage(error); }
    });
  }

  private finishSave(message: string): void {
    this.saving = false;
    this.showForm = false;
    this.notice = message;
    this.service.notifyFinanceChanged();
    this.load();
  }

  view(row: CashClosure): void {
    this.selectedClosure = row;
    this.selectedDetails = null;
    this.detailsLoading = true;
    this.service.getCashClosureSummary({ centre: row.centre, date: row.closure_date }).subscribe({
      next: response => {
        this.detailsLoading = false;
        if (Number(response?.success) === 1) this.selectedDetails = response?.data || null;
        else this.error = response?.message || 'Le détail historique est indisponible.';
      },
      error: error => { this.detailsLoading = false; this.error = this.errorMessage(error); }
    });
  }

  print(): void { window.print(); }
  exportPdf(): void { window.print(); }
  statusLabel(status: string): string { return status === 'validated' ? 'Validée' : status === 'draft' ? 'Brouillon' : status || 'Indisponible'; }
  isNegative(value: unknown): boolean { const amount = this.numeric(value); return amount !== null && amount < 0; }
  kpiValue(key: string): string {
    const summary = this.selectedDetails || this.dailySummary;
    const closure = this.selectedClosure || summary?.closure;
    if (key === 'opening_balance') return this.formatMoney(summary?.opening_balance);
    if (key === 'cash_receipts') return this.formatMoney(summary?.cash_receipts);
    if (key === 'cash_expenses') return this.formatMoney(summary?.cash_expenses);
    if (key === 'expected_balance') return this.formatMoney(summary?.expected_balance);
    if (key === 'actual_balance') return this.formatMoney(closure?.actual_balance ?? summary?.actual_balance);
    if (key === 'difference') {
      const difference = this.numeric(closure?.difference ?? closure?.difference_amount ?? summary?.difference);
      return this.formatMoney(difference);
    }
    return 'Indisponible';
  }
  statsValue(key: string): string { return this.stats && this.stats[key] != null ? String(this.stats[key]) : 'Indisponible'; }
  formatMoney(value: unknown): string {
    const amount = this.numeric(value);
    return amount === null ? 'Indisponible' : `${amount.toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`;
  }
  displayDate(value?: string | null): string {
    if (!value) return '—';
    const date = new Date(`${value.slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }
  total(row: CashClosure, type: 'receipts' | 'expenses'): string {
    const field = type === 'receipts' ? row.total_receipts : row.total_expenses;
    if (field != null) return this.formatMoney(field);
    return 'Indisponible';
  }
  classifyExpense(expense: UnclassifiedExpense): void {
    const selected = this.expenseClassification[expense.id];
    if (!this.canClassifyLegacyExpense || !selected?.method || this.classifyingExpenseId !== null) return;
    if (expense.payment_state === 'unknown' && (!this.canConfirmLegacyExpense || !['confirmed', 'pending'].includes(selected.state))) return;
    this.classifyingExpenseId = expense.id;
    this.error = '';
    const values: Record<string, unknown> = {
      amount: expense.amount,
      date: expense.effective_date,
      centre: expense.centre,
      description: expense.description || '',
      supplier: expense.supplier || '',
      invoice_number: expense.invoice_number || '',
      expense_type: expense.expense_type || '',
      payment_method: selected.method
    };
    if (expense.payment_state === 'unknown') values['payment_status'] = selected.state;
    this.service.updateFinanceLegacyEntry('expense', expense.id, values, this.requestId()).subscribe({
      next: response => {
        this.classifyingExpenseId = null;
        if (Number(response?.success) !== 1) { this.error = response?.message || 'La classification a été refusée par le serveur.'; return; }
        this.notice = 'Moyen de paiement de la dépense historique mis à jour et audité.';
        this.service.notifyFinanceChanged();
        this.load();
      },
      error: error => { this.classifyingExpenseId = null; this.error = this.errorMessage(error); }
    });
  }
  private emptyDraft(): { centre: string; closure_date: string; opening_balance: string; actual_cash_balance: string; observations: string } {
    return { centre: '', closure_date: this.today(), opening_balance: '', actual_cash_balance: '', observations: '' };
  }
  private today(): string { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-${parts.find(p => p.type === 'day')?.value}`; }
  private numeric(value: unknown): number | null { if (value === null || value === undefined || value === '') return null; const number = Number(value); return Number.isFinite(number) ? number : null; }
  private requestId(): string { return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`; }
  private errorMessage(error: any): string {
    const body = error?.error;
    if (body?.message) return String(body.message);
    if (body?.error) return String(body.error);
    if (error?.status === 0) return 'API de clôture de caisse indisponible.';
    if (error?.status === 404) return 'Les endpoints de clôture de caisse ne sont pas encore installés sur le VPS.';
    return `Erreur HTTP ${error?.status || 'inconnue'} lors de l’accès au service de caisse.`;
  }
}
