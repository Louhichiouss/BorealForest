import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { DatePeriod } from '../shared/date-period';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';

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
  updated_at?: string;
  correction_version?: number;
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
  transferCreateEnabled = false;
  transferEditEnabled = false;
  transferConfirmEnabled = false;
  transferCancelEnabled = false;
  accountCreateEnabled = false;
  accountEditEnabled = false;
  editingAccountId: number | null = null;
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
  activeModal: 'transfer' | 'account' | 'details' | null = null;
  get showForm(): boolean { return this.activeModal === 'transfer'; }
  get showAccountForm(): boolean { return this.activeModal === 'account'; }
  private accountModalReturnTo: 'transfer' | null = null;
  private accountTarget: 'source' | 'destination' = 'destination';
  editing: TransferRow | null = null;
  details: any = null;
  selectedFile: File | null = null;
  private correctionRequestId: string | null = null;
  draft: any = this.emptyDraft();
  private searchTimer: any;

  constructor(private app: AppComponent, private service: ServiceService, private centerContext: AdminCenterContextService, private authState: AuthSessionStateService, private popup: AdminPopupService) {}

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

  ngOnDestroy(): void { this.capabilitySubscription?.unsubscribe(); this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); clearTimeout(this.searchTimer); }

  onAuthenticated(user: any): void {
    this.authenticated = true;
    this.role = String(user?.role || '');
    this.loadMutationCapabilities();
    this.loadTransfers();
    this.loadAccounts();
  }
  onLoggedOut(): void { this.activeModal = null; this.accountError = ''; this.capabilitySubscription?.unsubscribe(); this.authenticated = false; this.role = ''; this.transferMutationsEnabled = false; this.transferCreateEnabled = false; this.transferEditEnabled = false; this.transferConfirmEnabled = false; this.transferCancelEnabled = false; this.accountCreateEnabled = false; this.accountEditEnabled = false; this.transfers = []; this.summary = null; this.accounts = []; this.accountsLoading = false; this.accountsError = ''; this.details = null; this.editing = null; this.selectedFile = null; this.offset = 0; }

  private capabilitySubscription?: Subscription;

  private loadMutationCapabilities(): void {
    this.capabilitySubscription?.unsubscribe();
    this.transferMutationsEnabled = false;
    this.transferCreateEnabled = false;
    this.transferEditEnabled = false;
    this.transferConfirmEnabled = false;
    this.transferCancelEnabled = false;
    this.accountCreateEnabled = false; this.accountEditEnabled = false;

    if (!this.authenticated) return;

    this.capabilitySubscription = this.service.getMutationCapabilities().subscribe({
      next: (response: any) => {
        const available = this.authenticated && Number(response?.success) === 1 ? response?.capabilities || {} : {};
        this.transferCreateEnabled = available.transfersCreate === true || available.transfers === true;
        this.transferEditEnabled = available.transfersEdit === true;
        this.transferConfirmEnabled = available.transfersConfirm === true;
        this.transferCancelEnabled = available.transfersCancel === true;
        this.accountCreateEnabled = available.bankAccountsCreate === true; this.accountEditEnabled = available.bankAccountsEdit === true;
        this.transferMutationsEnabled = this.transferCreateEnabled || this.transferEditEnabled || this.transferConfirmEnabled || this.transferCancelEnabled;
      },
      error: () => {
        this.transferMutationsEnabled = false;
        this.transferCreateEnabled = false;
        this.transferEditEnabled = false;
        this.transferConfirmEnabled = false;
        this.transferCancelEnabled = false;
        this.accountCreateEnabled = false; this.accountEditEnabled = false;
      }
    });
  }

  accountSaving = false;
  accountError = '';

  accountDraft = {
    centre: 'Tunis',
    bank_name: '',
    account_label: '',
    account_last4: ''
  };


  openAccountEdit(target: 'source' | 'destination'): void {
    if (!this.authenticated || !this.accountEditEnabled || !this.showForm) return;

    const id = Number(target === 'source'
      ? this.draft.source_account_id
      : this.draft.destination_account_id);

    const account = this.accounts.find(a => Number(a.id) === id);

    if (!account) return;

    this.editingAccountId = id;
    this.accountTarget = target;

    this.accountDraft = {
      centre: account.centre,
      bank_name: account.bank_name,
      account_label: account.account_label,
      account_last4: account.account_last4 || ''
    };

    this.accountError = '';
    this.accountModalReturnTo = 'transfer';
    this.activeModal = 'account';
  }
  openAccountCreate(target: 'source' | 'destination'): void {
    this.editingAccountId = null;
    if (!this.authenticated ||
        !this.accountCreateEnabled ||
        !this.showForm) return;

    this.accountTarget = target;
    this.accountDraft = {
      centre: this.showForm
        ? this.draft.centre
        : (this.centerFilter || 'Tunis'),
      bank_name: '',
      account_label: '',
      account_last4: ''
    };

    this.accountError = '';
    this.accountModalReturnTo = 'transfer';
    this.activeModal = 'account';
  }

  closeAccountForm(): void {
    if (!this.accountSaving) {
      this.activeModal = this.accountModalReturnTo;
      this.accountModalReturnTo = null;
      this.accountError = '';
    }
  }

  saveBankAccount(): void {
    if (this.accountSaving || !this.authenticated || !(this.editingAccountId ? this.accountEditEnabled : this.accountCreateEnabled)) return;

    const data = {
      centre: this.accountDraft.centre,
      bank_name: this.accountDraft.bank_name.trim(),
      account_label: this.accountDraft.account_label.trim(),
      account_last4: this.accountDraft.account_last4.trim()
    };

    if (!data.bank_name || !data.account_label) {
      this.accountError = 'La banque et le libelle sont obligatoires.';
      return;
    }

    if (data.account_last4 &&
        !/^[0-9]{4}$/.test(data.account_last4)) {
      this.accountError = 'Saisissez uniquement les quatre derniers chiffres.';
      return;
    }

    this.accountSaving = true;
    this.accountError = '';

    const request = this.editingAccountId ? this.service.updateBankAccount({...data, id: this.editingAccountId}) : this.service.createBankAccount(data); request.subscribe({
      next: (res: any) => {
        this.accountSaving = false;

        if (!this.authenticated) return;

        if (Number(res?.success) !== 1) {
          this.accountError =
            res?.message || 'Enregistrement refuse par le serveur.';
          return;
        }

        const createdId = Number(res?.id);
        if (!Number.isInteger(createdId) || createdId < 1) {
          this.accountError = 'Le serveur a confirmé la création sans retourner l’identifiant du compte.';
          return;
        }
        this.activeModal = this.accountModalReturnTo;
        this.accountModalReturnTo = null;
        this.notice = this.editingAccountId ? 'Compte bancaire modifié.' : 'Compte bancaire enregistré.'; this.editingAccountId = null;
        this.loadAccountsForForm(this.draft.centre, createdId);
      },
      error: (e: any) => {
        this.accountSaving = false;
        this.accountError =
          e?.error?.message ||
          'Impossible de créer le compte bancaire.';
      }
    });
  }

  get saveDisabledReason(): string {
    if (this.saving) return 'Enregistrement en cours.';
    if (this.editing ? !this.transferEditEnabled : !this.transferCreateEnabled) return 'Votre compte ne dispose pas de la permission nécessaire pour enregistrer ce virement.';
    if (!this.draft.centre) return 'Le centre est obligatoire.';
    if (!this.draft.transfer_date) return 'La date d’opération est obligatoire.';
    if (!this.draft.transfer_type) return 'Le type de virement est obligatoire.';
    if (!(Number(this.draft.amount) > 0)) return 'Saisissez un montant supérieur à zéro.';
    if (this.draft.transfer_type === 'incoming' && !this.draft.destination_account_id) return 'Sélectionnez un compte destinataire actif et autorisé pour ce centre.';
    if (this.draft.transfer_type === 'outgoing' && !this.draft.source_account_id) return 'Sélectionnez un compte source actif et autorisé pour ce centre.';
    if (this.draft.transfer_type === 'internal' && (!this.draft.source_account_id || !this.draft.destination_account_id)) return 'Sélectionnez les comptes source et destinataire actifs et autorisés.';
    if (this.draft.transfer_type === 'internal' && String(this.draft.source_account_id) === String(this.draft.destination_account_id)) return 'Les comptes source et destinataire doivent être différents.';
    return '';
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
  money(value: any): string { return value === null || value === undefined ? '—' : `${Number(value).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} DT`; }
  formatTransferDate(value: any): string {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    return match ? `${match[3]}/${match[2]}/${match[1]}${match[4] ? ` ${match[4]}:${match[5]}` : ''}` : '—';
  }
  typeLabel(type: string): string { return ({ incoming: 'Entrant', outgoing: 'Sortant', internal: 'Interne' } as any)[type] || type; }
  statusLabel(status: string): string { return ({ draft: 'Brouillon', pending: 'En attente', confirmed: 'Confirmé', rejected: 'Rejeté', cancelled: 'Annulé' } as any)[status] || status; }

  openCreate(): void { if (!this.transferCreateEnabled) return; this.details = null; this.activeModal = 'transfer'; this.editing = null; this.correctionRequestId = null; this.draft = this.emptyDraft(); this.selectedFile = null; this.error = ''; this.loadAccountsForForm(this.draft.centre); }
  canEditTransfer(row: TransferRow): boolean { return this.transferEditEnabled && (row.status === 'draft' || row.status === 'confirmed'); }
  canConfirmTransfer(row: TransferRow): boolean { return this.transferConfirmEnabled && (row.status === 'draft' || row.status === 'pending'); }
  canCancelTransfer(row: TransferRow): boolean { return this.transferCancelEnabled && ['draft', 'pending', 'rejected'].includes(row.status); }
  canRemoveDraft(row: TransferRow): boolean { return this.transferEditEnabled && (row.status !== 'confirmed' || this.transferCancelEnabled); }
  openEdit(row: TransferRow): void {
    if (!this.transferEditEnabled) return;
    if (row.status !== 'draft' && row.status !== 'confirmed') return;
    this.correctionRequestId = null;
    this.details = null; this.activeModal = 'transfer'; this.editing = row; this.draft = { ...row, transfer_date: String(row.transfer_date || '').slice(0, 10), source_account_id: row.source_account_id || '', destination_account_id: row.destination_account_id || '' }; this.selectedFile = null; this.error = '';
    this.loadAccountsForForm(row.centre);
  }
  closeForm(): void { if (!this.saving && this.activeModal === 'transfer') this.activeModal = null; }
  onFileSelected(event: Event): void { this.selectedFile = (event.target as HTMLInputElement).files?.[0] || null; }
  loadAccountsForForm(centre: string, preferredAccountId?: number): void {
    this.accountsLoading = true;
    this.accountsError = '';
    this.service.getTransferAccounts(centre).subscribe({
      next: (r: any) => {
        this.accounts = Number(r?.success) === 1 && Array.isArray(r?.data) ? r.data : [];
        this.accountsLoading = false;
        if (!this.accounts.length) this.accountsError = `Aucun compte bancaire actif n’est configuré pour ${centre}.`;
        if (preferredAccountId && this.accounts.some(account => Number(account.id) === preferredAccountId && account.centre === centre)) {
          const preferred = String(preferredAccountId);
          if (this.accountTarget === 'source' && this.draft.transfer_type !== 'incoming') this.draft.source_account_id = preferred;
          else if (this.accountTarget === 'destination' && this.draft.transfer_type !== 'outgoing') this.draft.destination_account_id = preferred;
        }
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

  async save(): Promise<void> {
    if (this.saving) return;
    if (this.editing ? !this.transferEditEnabled : !this.transferCreateEnabled) { this.error = 'Le serveur n’autorise pas cette opération.'; return; }
    if (!this.draft.centre || !this.draft.transfer_date || !this.draft.transfer_type || !(Number(this.draft.amount) > 0)) { this.error = 'Centre, date, type et montant positif sont obligatoires.'; return; }
    if (this.draft.transfer_type === 'incoming' && !this.draft.destination_account_id) { this.error = 'Sélectionnez le compte BorealForest qui reçoit ce virement.'; return; }
    if (this.draft.transfer_type === 'outgoing' && !this.draft.source_account_id) { this.error = 'Sélectionnez le compte BorealForest depuis lequel ce virement est émis.'; return; }
    if (this.draft.transfer_type === 'internal' && (!this.draft.source_account_id || !this.draft.destination_account_id || this.draft.source_account_id === this.draft.destination_account_id)) { this.error = 'Un transfert interne exige deux comptes bancaires différents.'; return; }
    const correctingConfirmed = this.editing?.status === 'confirmed';
    if (correctingConfirmed && !await this.popup.confirm('Cette correction modifiera le virement confirmé. Les valeurs avant et après seront conservées dans le journal d’audit.', 'Corriger le virement confirmé', 'Corriger')) return;
    this.saving = true; this.error = '';
    const payload: any = { ...this.draft, amount: String(this.draft.amount) };
    const request = this.editing
      ? correctingConfirmed
        ? this.service.correctTransfer({ ...payload, id: this.editing.id, expected_version: this.editing.correction_version ?? 0, request_id: this.correctionRequestId || (this.correctionRequestId = this.requestId()) })
        : this.service.updateTransfer({ ...payload, id: this.editing.id })
      : this.service.createTransfer({ ...payload, request_id: this.requestId() });
    request.subscribe({
      next: (res: any) => {
        if (!res?.success) { this.saving = false; this.error = res?.message || 'Le serveur n’a pas confirmé l’opération.'; return; }
        const id = Number(res.id || this.editing?.id);
        const finish = () => { this.saving = false; this.activeModal = null; this.notice = correctingConfirmed ? 'Virement confirmé corrigé et journalisé.' : this.editing ? 'Brouillon modifié.' : 'Brouillon créé.'; this.correctionRequestId = null; this.loadTransfers(); };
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
    this.activeModal = 'details';
    this.service.getTransferDetails(row.id).subscribe({ next: (res: any) => { this.details = res?.success ? res : null; if (!this.details) this.activeModal = null; }, error: () => { this.activeModal = null; this.error = 'Impossible de consulter le d\u00e9tail et l\u2019historique.'; } });
  }
  closeDetails(): void { this.details = null; if (this.activeModal === 'details') this.activeModal = null; }
  async confirm(row: TransferRow): Promise<void> { if (!this.canConfirmTransfer(row) || !await this.popup.confirm('Confirmer ce virement ?', 'Confirmer le virement', 'Confirmer')) return; this.action(this.service.confirmTransfer(row.id), 'Virement confirmé par le serveur.'); }
  async cancel(row: TransferRow): Promise<void> { if (!this.canCancelTransfer(row) || !await this.popup.confirm('Annuler ce virement ?', 'Annuler le virement', 'Annuler')) return; this.action(this.service.cancelTransfer(row.id), 'Virement annulé par le serveur.'); }
  async removeDraft(row: TransferRow): Promise<void> { if (!this.canRemoveDraft(row) || !await this.popup.confirm('Supprimer ce virement ? Il sera retiré des listes et des totaux. Cette action ne doit être utilisée que pour un enregistrement erroné.', 'Supprimer le virement', 'Supprimer')) return; this.action(this.service.deleteTransferDraft(row.id), 'Virement supprimé avec succès.'); }
  private action(request: any, success: string): void {
    if (!this.transferMutationsEnabled) { this.error = 'Le serveur n’autorise pas cette opération.'; return; }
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
