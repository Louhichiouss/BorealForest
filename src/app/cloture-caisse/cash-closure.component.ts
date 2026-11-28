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
  expected_cash_balance?: number | string | null;
  actual_cash_balance?: number | string | null;
  cash_variance?: number | string | null;
  status: 'draft' | 'validated' | string;
  observations?: string | null;
  correction_version?: number;
}

interface CashBreakdown {
  cash?: number | string | null;
  cheque?: number | string | null;
  transfer?: number | string | null;
}

interface CashSummary {
  closure_date?: string;
  centre?: string;
  receipts?: CashBreakdown;
  expenses?: CashBreakdown;
  physical_movements?: { cash_in?: number | string | null; cash_out?: number | string | null };
  source_counts?: Record<string, number | null>;
  opening_balance?: number | string | null;
  expected_cash_balance?: number | string | null;
  actual_cash_balance?: number | string | null;
  cash_variance?: number | string | null;
  lines?: Array<{ label: string; payment_method?: string; amount: number | string | null; note?: string | null }>;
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
    { key: 'expected_cash_balance', label: 'Solde attendu en caisse', tone: 'violet', icon: 'wallet' },
    { key: 'actual_cash_balance', label: 'Solde réel en caisse', tone: 'green', icon: 'coins' },
    { key: 'cash_variance', label: 'Écart de caisse', tone: 'red', icon: 'scale' }
  ];

  user: ApiSessionUser | null = null;
  authenticated = false;
  loading = false;
  saving = false;
  unavailable = false;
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

  private authSubscription?: Subscription;
  private centreSubscription?: Subscription;
  private summarySubscription?: Subscription;

  constructor(
    private service: ServiceService,
    private centreContext: AdminCenterContextService,
    private authState: AuthSessionStateService
  ) {}

  ngOnInit(): void {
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
  }

  get allowedCentres(): string[] {
    const scope = this.user?.centre_scope;
    return scope && this.centres.includes(scope) ? [scope] : this.centres;
  }

  get responsibleOptions(): Array<{ id: string; name: string }> {
    const seen = new Map<string, string>();
    this.closures.forEach(row => {
      if (row.responsible_user_id) seen.set(String(row.responsible_user_id), row.responsible_name || `Compte ${row.responsible_user_id}`);
    });
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }

  get expectedForDraft(): number | null {
    const opening = this.numeric(this.formDraft.opening_balance);
    const receipts = this.numeric(this.dailySummary?.receipts?.cash);
    const expenses = this.numeric(this.dailySummary?.expenses?.cash);
    const cashIn = this.numeric(this.dailySummary?.physical_movements?.cash_in);
    const cashOut = this.numeric(this.dailySummary?.physical_movements?.cash_out);
    if ([opening, receipts, expenses, cashIn, cashOut].some(value => value === null)) return null;
    return opening! + receipts! - expenses! + cashIn! - cashOut!;
  }

  get varianceForDraft(): number | null {
    const actual = this.numeric(this.formDraft.actual_cash_balance);
    const expected = this.expectedForDraft;
    return actual === null || expected === null ? null : actual - expected;
  }

  load(): void {
    if (!this.authenticated) return;
    this.loading = true;
    this.error = '';
    this.unavailable = false;
    const filters: Record<string, string> = {};
    if (this.searchDate) filters['date'] = this.searchDate;
    if (this.centreFilter) filters['centre'] = this.centreFilter;
    if (this.responsibleFilter) filters['responsible_id'] = this.responsibleFilter;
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
        if (Number(response?.success) === 1) this.stats = response?.stats || response?.data || null;
        else { this.stats = null; if (!this.error) this.error = response?.message || 'Les indicateurs sont indisponibles.'; }
        done();
      },
      error: error => { this.stats = null; if (!this.error) this.error = this.errorMessage(error); this.unavailable = true; done(); }
    });
    this.loadDailySummary(this.searchDate, this.centreFilter || this.defaultCentre());
  }

  loadDailySummary(date: string, centre: string): void {
    if (!this.authenticated || !date || !centre) { this.dailySummary = null; return; }
    this.summarySubscription?.unsubscribe();
    this.summarySubscription = this.service.getCashClosureSummary({ date, centre }).subscribe({
      next: response => this.dailySummary = Number(response?.success) === 1 ? (response?.data || null) : null,
      error: () => this.dailySummary = null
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
    if (!this.authenticated || this.saving) return;
    this.editing = null;
    this.formError = '';
    this.formDraft = {
      centre: this.centreFilter || this.defaultCentre(),
      closure_date: this.searchDate || this.today(),
      opening_balance: '', actual_cash_balance: '', observations: ''
    };
    this.showForm = true;
    this.loadDailySummary(this.formDraft.closure_date, this.formDraft.centre);
  }

  openEdit(row: CashClosure): void {
    if (!this.authenticated || this.saving) return;
    this.editing = row;
    this.formError = '';
    this.formDraft = {
      centre: row.centre,
      closure_date: row.closure_date,
      opening_balance: row.opening_balance == null ? '' : String(row.opening_balance),
      actual_cash_balance: row.actual_cash_balance == null ? '' : String(row.actual_cash_balance),
      observations: row.observations || ''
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
    if (!this.formDraft.closure_date || !this.allowedCentres.includes(this.formDraft.centre)
      || this.numeric(this.formDraft.opening_balance) === null || this.numeric(this.formDraft.actual_cash_balance) === null) {
      this.formError = 'Renseignez le centre, la date, le solde d’ouverture et le montant réel compté.';
      return;
    }
    if (this.editing && this.numeric(this.editing.correction_version) === null) {
      this.formError = 'La version de cette clôture est absente. Actualisez l’historique avant de la modifier.';
      return;
    }
    if (this.expectedForDraft === null || this.varianceForDraft === null) {
      this.formError = 'Le résumé réel de caisse est indisponible pour cette journée. La clôture ne peut pas être enregistrée.';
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
      actual_cash_balance: this.numeric(this.formDraft.actual_cash_balance),
      observations: this.formDraft.observations.trim() || null,
      request_id: this.requestId()
    };
    if (this.editing) {
      request['id'] = this.editing.id;
      request['expected_version'] = this.editing.correction_version ?? null;
    }
    if (isCorrection) request['correction_reason'] = this.formDraft.observations.trim() || 'Correction de clôture';

    this.service.mutateCashClosure(request).subscribe({
      next: response => {
        if (Number(response?.success) !== 1) { this.saving = false; this.formError = response?.message || 'Enregistrement refusé par le serveur.'; return; }
        const result = response?.data || response;
        const id = Number(result?.id || response?.id || this.editing?.id);
        if (targetStatus === 'validated' && response?.status !== 'validated' && result?.status !== 'validated') {
          if (!Number.isFinite(id) || id <= 0) { this.finishSave('La clôture a été enregistrée en brouillon. Son identifiant manque pour la validation.'); return; }
          const version = this.numeric(result?.correction_version ?? result?.version ?? this.editing?.correction_version);
          if (version === null) { this.finishSave('Le brouillon a été enregistré, mais sa version manque pour le valider. Actualisez l’historique puis validez-le.'); return; }
          this.service.mutateCashClosure({ action: 'validate', id, expected_version: version, request_id: this.requestId() }).subscribe({
            next: validation => {
              if (Number(validation?.success) !== 1) { this.finishSave(validation?.message || 'Le brouillon est enregistré, mais la validation a été refusée.'); return; }
              this.finishSave(validation?.message || 'Clôture validée.');
            },
            error: error => this.finishSave(`Le brouillon est enregistré, mais la validation a échoué : ${this.errorMessage(error)}`)
          });
          return;
        }
        this.finishSave(response?.message || (targetStatus === 'validated' ? 'Clôture validée.' : 'Brouillon enregistré.'));
      },
      error: error => { this.saving = false; this.formError = this.errorMessage(error); }
    });
  }

  private finishSave(message: string): void {
    this.saving = false;
    this.showForm = false;
    this.notice = message;
    this.load();
  }

  view(row: CashClosure): void {
    this.selectedClosure = row;
    this.selectedDetails = null;
    this.detailsLoading = true;
    this.service.getCashClosureSummary({ closure_id: String(row.id) }).subscribe({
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
  kpiValue(key: string): string { return this.formatMoney(this.stats?.[key]); }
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
    return this.formatMoney(type === 'receipts' ? row.cash_receipts : row.cash_expenses);
  }
  private emptyDraft(): { centre: string; closure_date: string; opening_balance: string; actual_cash_balance: string; observations: string } {
    return { centre: '', closure_date: this.today(), opening_balance: '', actual_cash_balance: '', observations: '' };
  }
  private defaultCentre(): string { return this.user?.centre_scope || this.centreContext.selectedCentre || this.centres[0]; }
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
