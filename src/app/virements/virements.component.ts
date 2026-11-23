import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { DatePeriod } from '../shared/date-period';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';

interface TransferRow {
  id: number;
  transfer_date: string;
  centre: string;
  transfer_type: 'incoming' | 'outgoing' | 'internal';
  amount: string | number;
  currency: string;
  status: string;
  bank_reference?: string | null;
  sender_name?: string | null;
  beneficiary_name?: string | null;
  sender_bank?: string | null;
  beneficiary_bank?: string | null;
  source_account_id?: number | null;
  destination_account_id?: number | null;
  reason?: string | null;
  description?: string | null;
}

interface TransferAccount {
  id: number;
  centre: string;
  bank_name: string;
  account_label: string;
  account_last4?: string | null;
  currency: string;
}

@Component({ selector: 'app-virements', templateUrl: './virements.component.html', styleUrls: ['./virements.component.css'] })
export class VirementsComponent implements OnInit, OnDestroy {
  authenticated = false;
  role = '';
  loading = false;
  saving = false;
  transferMutationsEnabled = false;
  error = '';
  notice = '';
  transfers: TransferRow[] = [];
  accounts: TransferAccount[] = [];
  accountsLoading = false;
  accountsError = '';
  summary: any = null;
  offset = 0;
  readonly pageSize = 100;
  searchText = '';
  centerFilter = '';
  typeFilter = '';
  statusFilter = '';
  selectedPeriod: DatePeriod = 'all';
  customStart = '';
  customEnd = '';
  showCustomDates = false;
  showForm = false;
  editing: TransferRow | null = null;
  details: any = null;
  selectedFile: File | null = null;
  draft: any = this.emptyDraft();
  private searchTimer: any;

  constructor(private app: AppComponent, private service: ServiceService, private centerContext: AdminCenterContextService, private authState: AuthSessionStateService) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;

  ngOnInit(): void {
    this.authSubscription = this.authState.user$.subscribe(user => {
      if (user) this.onAuthenticated(user);
      else this.onLoggedOut();
    });
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      this.centerFilter = center;
      if (this.authenticated) this.onCentreChange();
    });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); clearTimeout(this.searchTimer); }

  onAuthenticated(user: any): void {
    this.authenticated = true;
    this.role = String(user?.role || '');
    this.loadMutationCapabilities();
    this.loadTransfers();
    this.loadAccounts();
  }
  onLoggedOut(): void { this.authenticated = false; this.role = ''; this.transferMutationsEnabled = false; this.transfers = []; this.summary = null; this.accounts = []; this.accountsLoading = false; this.accountsError = ''; this.details = null; this.editing = null; this.selectedFile = null; this.showForm = false; this.offset = 0; }

  private loadMutationCapabilities(): void {
    this.transferMutationsEnabled = false;
    this.service.getMutationCapabilities().subscribe({
      next: (response: any) => { this.transferMutationsEnabled = Number(response?.success) === 1 && response?.capabilities?.transfers === true; },
      error: () => { this.transferMutationsEnabled = false; }
    });
  }

  private emptyDraft(): any {
    return { transfer_date: this.localToday(), centre: this.centerFilter || 'Tunis', transfer_type: 'incoming', amount: '', sender_name: '', beneficiary_name: '', sender_bank: '', beneficiary_bank: '', source_account_id: '', destination_account_id: '', bank_reference: '', reason: '', description: '' };
  }

  private localToday(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private periodBounds(): { from?: string; to?: string } {
    const today = new Date();
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (this.selectedPeriod === 'today') return { from: this.localToday(), to: this.localToday() };
    if (this.selectedPeriod === 'month') return { from: key(new Date(today.getFullYear(), today.getMonth(), 1)), to: key(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
    if (this.selectedPeriod === 'year') return { from: key(new Date(today.getFullYear(), 0, 1)), to: key(new Date(today.getFullYear(), 11, 31)) };
    if (this.selectedPeriod === 'custom') return { from: this.customStart || undefined, to: this.customEnd || undefined };
    return {};
  }

  loadTransfers(keepOffset = false): void {
    if (!this.authenticated) return;
    if (!keepOffset) this.offset = 0;
    this.loading = true;
    this.error = '';
    const dates = this.periodBounds();
    const filters: Record<string, string> = {
      q: this.searchText.trim(), centre: this.centerFilter, type: this.typeFilter, status: this.statusFilter,
      from: dates.from || '', to: dates.to || '', limit: String(this.pageSize), offset: String(this.offset)
    };
    this.service.getTransfers(filters).subscribe({
      next: (res: any) => {
        this.transfers = Array.isArray(res?.data) ? res.data : [];
        this.summary = res?.summary || null;
        this.loading = false;
      },
      error: (e: any) => {
        this.loading = false;
        this.error = e?.status === 401 ? 'Session expirée. Reconnectez-vous.' : 'Impossible de charger les virements depuis le service local.';
      }
    });
  }

  loadAccounts(): void {
    this.accountsLoading = true;
    this.accountsError = '';
    this.service.getTransferAccounts(this.centerFilter).subscribe({
      next: (res: any) => {
        this.accounts = Number(res?.success) === 1 && Array.isArray(res?.data) ? res.data : [];
        this.accountsLoading = false;
        if (!this.accounts.length) this.accountsError = 'Aucun compte bancaire actif n’est configuré pour ce périmètre. Aucun compte fictif n’a été créé.';
      },
      error: (e: any) => {
        this.accounts = [];
        this.accountsLoading = false;
        this.accountsError = e?.status === 403 ? 'Votre rôle ne permet pas de consulter les comptes de ce centre.' : 'Impossible de charger les comptes bancaires autorisés.';
      }
    });
  }

  onSearch(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.loadTransfers(), 300);
  }

  setPeriod(period: DatePeriod): void { this.selectedPeriod = period; this.showCustomDates = period === 'custom'; this.loadTransfers(); }
  applyCustomPeriod(): void {
    if (this.customStart && this.customEnd && this.customStart > this.customEnd) { this.error = 'La date de début doit précéder la date de fin.'; return; }
    this.selectedPeriod = 'custom'; this.showCustomDates = true; this.loadTransfers();
  }
  onCentreChange(): void {
    const previous = this.centerContext.selectedCentre;
    this.centerFilter = this.centerContext.setSelectedCentre(this.centerFilter);
    if (previous === this.centerFilter) {
      this.loadAccounts();
      this.loadTransfers();
    }
  }
  previousPage(): void { this.offset = Math.max(0, this.offset - this.pageSize); this.loadTransfers(true); }
  nextPage(): void { if (this.offset + this.pageSize < Number(this.summary?.total || 0)) { this.offset += this.pageSize; this.loadTransfers(true); } }
  get rangeStart(): number { return this.transfers.length ? this.offset + 1 : 0; }
  get rangeEnd(): number { return this.offset + this.transfers.length; }
  get pageNumber(): number { return Math.floor(this.offset / this.pageSize) + 1; }

  get kpis(): any[] {
    const s = this.summary;
    if (!s) return [];
    return [
      { title: 'Total des virements', value: s.total ?? '—', icon: 'bank', tone: 'blue', note: 'Lignes correspondant aux filtres' },
      { title: 'Entrants confirmés', value: this.money(s.incoming), icon: 'money', tone: 'teal', note: 'Montants confirmés' },
      { title: 'Sortants confirmés', value: this.money(s.outgoing), icon: 'expense', tone: 'orange', note: 'Montants confirmés' },
      { title: 'Transferts internes', value: this.money(s.internal), icon: 'sessions', tone: 'violet', note: 'Exclus des recettes externes' },
      { title: 'En attente', value: s.pending ?? '—', icon: 'clock', tone: 'amber', note: 'Nombre de virements' },
      { title: 'Confirmés', value: s.confirmed ?? '—', icon: 'check', tone: 'green', note: 'Nombre de virements' }
    ];
  }
  money(value: any): string { return value === null || value === undefined ? '—' : `${Number(value).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`; }
  formatTransferDate(value: any): string {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    return match ? `${match[3]}/${match[2]}/${match[1]}${match[4] ? ` ${match[4]}:${match[5]}` : ''}` : '—';
  }
  typeLabel(type: string): string { return ({ incoming: 'Entrant', outgoing: 'Sortant', internal: 'Interne' } as any)[type] || type; }
  statusLabel(status: string): string { return ({ draft: 'Brouillon', pending: 'En attente', confirmed: 'Confirmé', rejected: 'Rejeté', cancelled: 'Annulé' } as any)[status] || status; }

  openCreate(): void { this.editing = null; this.draft = this.emptyDraft(); this.selectedFile = null; this.error = ''; this.showForm = true; this.loadAccountsForForm(this.draft.centre); }
  openEdit(row: TransferRow): void {
    if (!this.transferMutationsEnabled) return;
    if (row.status !== 'draft') return;
    this.editing = row; this.draft = { ...row, transfer_date: String(row.transfer_date || '').slice(0, 10), source_account_id: row.source_account_id || '', destination_account_id: row.destination_account_id || '' }; this.selectedFile = null; this.error = ''; this.showForm = true;
    this.loadAccountsForForm(row.centre);
  }
  closeForm(): void { if (!this.saving) this.showForm = false; }
  onFileSelected(event: Event): void { this.selectedFile = (event.target as HTMLInputElement).files?.[0] || null; }
  loadAccountsForForm(centre: string): void {
    this.accountsLoading = true;
    this.accountsError = '';
    this.service.getTransferAccounts(centre).subscribe({
      next: (r: any) => {
        this.accounts = Number(r?.success) === 1 && Array.isArray(r?.data) ? r.data : [];
        this.accountsLoading = false;
        if (!this.accounts.length) this.accountsError = `Aucun compte bancaire actif n’est configuré pour ${centre}.`;
      },
      error: (e: any) => {
        this.accounts = [];
        this.accountsLoading = false;
        this.accountsError = e?.status === 403 ? 'Votre rôle ne permet pas de consulter les comptes de ce centre.' : 'Impossible de charger les comptes bancaires autorisés.';
      }
    });
  }

  onTransferTypeChange(): void {
    if (this.draft.transfer_type === 'incoming') this.draft.source_account_id = '';
    if (this.draft.transfer_type === 'outgoing') this.draft.destination_account_id = '';
  }

  save(): void {
    if (this.saving) return;
    if (!this.transferMutationsEnabled) { this.error = 'La création et la modification des virements sont suspendues jusqu’à l’autorisation des écritures sur la base historique.'; return; }
    if (!this.draft.centre || !this.draft.transfer_date || !this.draft.transfer_type || !(Number(this.draft.amount) > 0)) { this.error = 'Centre, date, type et montant positif sont obligatoires.'; return; }
    if (this.draft.transfer_type === 'incoming' && !this.draft.destination_account_id) { this.error = 'Sélectionnez le compte BorealForest qui reçoit ce virement.'; return; }
    if (this.draft.transfer_type === 'outgoing' && !this.draft.source_account_id) { this.error = 'Sélectionnez le compte BorealForest depuis lequel ce virement est émis.'; return; }
    if (this.draft.transfer_type === 'internal' && (!this.draft.source_account_id || !this.draft.destination_account_id || this.draft.source_account_id === this.draft.destination_account_id)) { this.error = 'Un transfert interne exige deux comptes bancaires différents.'; return; }
    this.saving = true; this.error = '';
    const payload = { ...this.draft, amount: String(this.draft.amount), request_id: this.editing ? undefined : this.requestId() };
    const request = this.editing ? this.service.updateTransfer({ ...payload, id: this.editing.id }) : this.service.createTransfer(payload);
    request.subscribe({
      next: (res: any) => {
        if (!res?.success) { this.saving = false; this.error = res?.message || 'Le serveur n’a pas confirmé l’opération.'; return; }
        const id = Number(res.id || this.editing?.id);
        const finish = () => { this.saving = false; this.showForm = false; this.notice = this.editing ? 'Brouillon modifié.' : 'Brouillon créé.'; this.loadTransfers(); };
        if (this.selectedFile && id) this.service.uploadTransferAttachment(id, this.selectedFile).subscribe({ next: () => finish(), error: () => { this.saving = false; this.error = 'Le brouillon est enregistré, mais le justificatif n’a pas été téléversé.'; this.loadTransfers(); } });
        else finish();
      },
      error: (e: any) => { this.saving = false; this.error = this.transferError(e); }
    });
  }

  private transferError(error: any): string {
    const message = String(error?.error?.message || '');
    if (/Invalid bank account/i.test(message)) return 'Identifiant de compte bancaire invalide.';
    if (/Bank account is not active/i.test(message)) return 'Le compte choisi est inactif ou n’est pas autorisé pour ce centre.';
    if (/Writes are disabled|mutation capability is disabled/i.test(message)) return 'Les écritures de virement sont suspendues jusqu’à validation de leur activation.';
    if (error?.status === 403) return 'Votre rôle ou votre périmètre ne permet pas cette opération.';
    if (error?.status === 401) return 'Votre session a expiré. Reconnectez-vous.';
    return message || 'Échec de l’enregistrement. Aucune confirmation serveur reçue.';
  }

  private requestId(): string {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `transfer-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  view(row: TransferRow): void {
    this.details = null;
    this.service.getTransferDetails(row.id).subscribe({ next: (res: any) => this.details = res?.success ? res : null, error: () => this.error = 'Impossible de consulter le détail et l’historique.' });
  }
  closeDetails(): void { this.details = null; }
  confirm(row: TransferRow): void { if (!confirm('Confirmer ce virement ?')) return; this.action(this.service.confirmTransfer(row.id), 'Virement confirmé par le serveur.'); }
  cancel(row: TransferRow): void { if (!confirm('Annuler ce virement ?')) return; this.action(this.service.cancelTransfer(row.id), 'Virement annulé par le serveur.'); }
  removeDraft(row: TransferRow): void { if (!confirm('Retirer ce brouillon ? Il sera conservé dans l’historique d’audit.')) return; this.action(this.service.deleteTransferDraft(row.id), 'Brouillon retiré.'); }
  private action(request: any, success: string): void {
    if (!this.transferMutationsEnabled) { this.error = 'Les opérations sur les virements sont suspendues jusqu’à validation des écritures.'; return; }
    this.error = ''; this.notice = '';
    request.subscribe({ next: (r: any) => { if (r?.success) { this.notice = success; this.loadTransfers(); } else this.error = r?.message || 'Action refusée par le serveur.'; }, error: (e: any) => this.error = e?.error?.message || 'Action refusée ou non disponible.' });
  }
  download(id: number, name: string): void {
    this.service.downloadTransferAttachment(id).subscribe({ next: blob => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name || 'justificatif'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, error: () => this.error = 'Téléchargement protégé indisponible.' });
  }
  private mobileMenuOpen = false;
  toggleMobileMenu(): void { this.mobileMenuOpen = !this.mobileMenuOpen; }
  closeMobileMenu(): void { this.mobileMenuOpen = false; }
}
