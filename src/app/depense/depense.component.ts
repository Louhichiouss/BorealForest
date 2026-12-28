import { Component, OnInit } from '@angular/core';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { FormBuilder, Validators } from '@angular/forms';
import { Chart, registerables } from 'chart.js';
import { Router } from '@angular/router';
import { OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';
import { financePeriodRange } from '../shared/finance-period-range';
type PeriodFilter = 'today' | 'month' | 'year' | 'all' | 'custom';
Chart.register(...registerables);
@Component({
  selector: 'app-depense',
  templateUrl: './depense.component.html',
  styleUrls: ['./depense.component.css']
})
export class DepenseComponent implements OnInit, OnDestroy {
  financeLedgerAvailable = false;
  financeLedgerWriteEnabled = false;
  financeLegacyWriteEnabled = false;
  financeLedgerConfirmEnabled = false;
  financeAttachmentsEnabled = false;
  financeLedgerLoading = false;
  financeLedgerSaving = false;
  financeLedgerMessage = '';
  depensesUnavailableMessage = '';
  depensesAvailable = false;
  depenseStatusAvailable = false;
  depenseAmountsAvailable = false;
  apiAuthenticated = false;
    depenses: any[] = [];
  private paymentTotalsByCentre: Record<string, any | null> = {};
  filteredDepenses: any[] = [];
typeChart: any;
  logo = '';
photo = '';

  searchText = '';
  centerFilter = '';
  typeFilter = '';
  statusFilter: 'active' | 'cancelled' | 'all' = 'active';

  selectedPeriod: PeriodFilter = 'month';
  showCustomDates = false;
  customStart = '';
  customEnd = '';

  showFormModal = false;
  showDetailsModal = false;
  isEditMode = false;
  selectedDepense: any = null;

  selectedDepenseFile: File | null = null;

  depenseForm = this.fb.group({
    id: [null],
    depense: ['', Validators.required],
    description: ['', Validators.required],
    date: ['', Validators.required],
    region: ['', Validators.required],
    type: ['Autre'],
    payment_method: ['', Validators.required],
    fournisseur: [''],
    numero_facture: [''],
    payment_status: ['pending', Validators.required]
  });

  readonly paymentMethods = [
    { value: 'cash', label: 'Espèces' },
    { value: 'cheque', label: 'Chèque' },
    { value: 'transfer', label: 'Virement' },
    { value: 'card', label: 'Carte bancaire' }
  ];

constructor(
  private appcomponent: AppComponent,
  private service: ServiceService,
  private fb: FormBuilder,
  private router: Router,
  private centerContext: AdminCenterContextService,
  private authState: AuthSessionStateService,
  private popup: AdminPopupService
) {}
  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  private financeRefreshSubscription?: Subscription;
  onApiAuthenticated(): void { this.apiAuthenticated = true; this.loadMutationCapabilities(); this.loadDepenses(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.financeLedgerAvailable = false; this.financeLedgerWriteEnabled = false; this.financeLegacyWriteEnabled = false; this.financeLedgerConfirmEnabled = false; this.financeAttachmentsEnabled = false; this.financeLedgerLoading = false; this.financeLedgerSaving = false; this.depensesAvailable = false; this.depenseStatusAvailable = false; this.depenseAmountsAvailable = false; this.depenses = []; this.filteredDepenses = []; this.showFormModal = false; this.showDetailsModal = false; }
  ngOnInit(): void {
  this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => { this.centerFilter = center; this.applyFilters(); });
  this.authSubscription = this.authState.user$.subscribe(user => {
    if (user) { this.apiAuthenticated = true; this.loadAdmin(); this.loadMutationCapabilities(); this.loadDepenses(); }
    else this.onApiLoggedOut();
  });
  this.financeRefreshSubscription = this.service.financeRefresh$.subscribe(() => { if (this.apiAuthenticated) this.loadDepenses(); });

  this.selectedPeriod = 'month';
}

loadDepenses(): void {
  this.service.getdepense().subscribe({ next: (result: any) => {
    const rows = result?.data || result || [];
    this.depensesAvailable = Number(result?.success) === 1 && Array.isArray(rows);
    this.depenseAmountsAvailable = Number(result?.success) === 1 && Array.isArray(rows) && rows.every((d: any) => this.hasAmount(d.depense ?? d.Depense ?? d.amount ?? d.montant));
    this.depenseStatusAvailable = Array.isArray(result?.columns) && (result.columns.includes('payment_status') || result.columns.includes('statut') || result.columns.includes('status'));
    this.depensesUnavailableMessage = this.depensesAvailable ? '' : String(result?.message || 'Données historiques indisponibles.');

    this.depenses = rows.map((d: any) => this.normalizeDepense(d));
    this.depenses.forEach(dep => this.loadExpenseDocument(dep, true));
    this.loadPaymentTotals();
    this.applyFilters();
    this.loadFinanceLedger();

    this.applyFilters();

    setTimeout(() => {
      this.renderTypeChart();
    }, 100);
  }, error: (error: any) => { this.depensesAvailable = false; this.depenseAmountsAvailable = false; this.depenseStatusAvailable = false; this.depenses = []; this.filteredDepenses = []; this.depensesUnavailableMessage = `Lecture des dépenses impossible (HTTP ${error?.status || 'inconnu'}).`; } });
}

private loadMutationCapabilities(): void {
  this.service.getMutationCapabilities().subscribe({
    next: (response: any) => {
      this.financeLedgerWriteEnabled = response?.success === 1 && response?.capabilities?.financeLedger === true;
      this.financeLegacyWriteEnabled = response?.success === 1 && response?.capabilities?.financeLegacy === true;
      this.financeLedgerConfirmEnabled = response?.success === 1 && response?.capabilities?.financeLedgerConfirm === true;
      this.financeAttachmentsEnabled = response?.success === 1 && response?.capabilities?.financeAttachments === true;
    },
    error: () => { this.financeLedgerWriteEnabled = false; this.financeLegacyWriteEnabled = false; this.financeLedgerConfirmEnabled = false; this.financeAttachmentsEnabled = false; }
  });
}

private loadFinanceLedger(): void {
  if (!this.apiAuthenticated) return;
  this.financeLedgerLoading = true;
  this.service.getFinanceLedger('expense').subscribe({
    next: (response: any) => {
      this.financeLedgerAvailable = response?.success === 1 && response?.available === true;
      const rows = Array.isArray(response?.data) ? response.data.map((entry: any) => this.normalizeLedgerExpense(entry)) : [];
      this.depenses = [...this.depenses.filter((row: any) => row.source !== 'ledger'), ...rows];
      rows.forEach((dep: any) => this.loadExpenseDocument(dep, true));
      this.financeLedgerMessage = this.financeLedgerAvailable ? '' : 'Le registre des nouvelles écritures n’est pas disponible.';
      this.applyFilters();
    },
    error: (error: any) => { this.financeLedgerAvailable = false; this.financeLedgerLoading = false; this.financeLedgerMessage = `Registre financier indisponible (HTTP ${error?.status || 'inconnu'}).`; },
    complete: () => { this.financeLedgerLoading = false; }
  });
}

private normalizeLedgerExpense(entry: any): any {
  const status = String(entry?.status || 'pending');
  const date = String(entry?.effective_at || '').slice(0, 10);
  return { ...entry, source: 'ledger', ledgerId: Number(entry.id), id: `ledger-${entry.id}`, num: entry.reference || `REG-DEP-${entry.id}`,
    amount: this.toNumber(entry.amount), depense: this.toNumber(entry.amount), amountAvailable: true, date, jour: this.getFrenchDay(date),
    region: entry.centre, type: entry.category || 'Autre', fournisseur: entry.reference || entry.category || 'Non renseigné',
    statut: status === 'confirmed' ? 'Payé' : status === 'reversed' ? 'Annulé' : 'En attente', ledgerStatus: status,
    description: entry.description || entry.category || '—', scan: entry.attachment_name || '—', attachmentId: entry.attachment_id ? Number(entry.attachment_id) : null };
}

private financeStatus(row: any): 'confirmed' | 'pending' | 'reversed' | 'unknown' {
  if (row?.source === 'ledger') return ['confirmed', 'pending', 'reversed'].includes(String(row.ledgerStatus)) ? row.ledgerStatus : 'unknown';
  if (row?.legacyStatus === 'reversed') return 'reversed';
  const explicit = String(row?.payment_status || '').toLowerCase();
  if (explicit === 'confirmed' || explicit === 'pending') return explicit;
  if (explicit === 'cancelled') return 'reversed';
  const status = String(row?.statut || row?.status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  if (['annule', 'annulee', 'reversed', 'cancelled', 'canceled'].includes(status)) return 'reversed';
  if (['paye', 'payee', 'paid', 'confirmed', 'regle', 'reglee'].includes(status)) return 'confirmed';
  if (['impaye', 'impayee', 'en attente', 'pending', 'unpaid'].includes(status)) return 'pending';
  return 'unknown';
}
private isCountable(row: any): boolean { return this.financeStatus(row) !== 'reversed'; }
private requestId(): string { return `ui-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`; }
centers = ['Tunis', 'Sousse', 'Sfax'];

expenseTypes = [
  { name: 'STEG', color: '#7C3AED' },
  { name: 'SONEDE', color: '#0284C7' },
  { name: 'Loyer', color: '#2563EB' },
  { name: 'Internet', color: '#06B6D4' },
  { name: 'CNSS', color: '#0EA5E9' },
  { name: 'CNAM', color: '#14B8A6' },
  { name: 'Salaires', color: '#22C55E' },
  { name: 'Marketing', color: '#16A34A' },
  { name: 'Carburant / Transport', color: '#D97706' },
  { name: 'Maintenance', color: '#F59E0B' },
  { name: 'Produits de nettoyage', color: '#EC4899' },
  { name: 'Fournitures de bureau', color: '#8B5CF6' },
  { name: 'Alimentation', color: '#84CC16' },
  { name: 'Autre', color: '#DC2626' }
];

donutGradient(): string {
  const total = this.totalDepenses || 1;
  let start = 0;

  const parts = this.expenseTypes.map(t => {
    const value = this.totalByType(t.name);
    const percent = (value / total) * 100;
    const end = start + percent;
    const segment = `${t.color} ${start}% ${end}%`;
    start = end;
    return segment;
  });

  return `conic-gradient(${parts.join(', ')})`;
}
  normalizeDepense(d: any): any {
    const rawAmount = d.depense ?? d.Depense ?? d.amount ?? d.montant;
    const amountAvailable = this.hasAmount(rawAmount);
    const amount = amountAvailable ? this.toNumber(rawAmount) : 0;
    const description = d.description || '—';

    return {
      ...d,
      id: d.id,
      amountAvailable,
      num: d.numero_facture || `EXP-${d.date ? String(d.date).slice(0, 4) : new Date().getFullYear()}-${String(d.id || '').padStart(3, '0')}`,
      amount,
      depense: amount,
      description,
      fournisseur: d.fournisseur || description,
      date: d.date || '',
      jour: d.jour || '',
      region: d.region || 'Non renseigné',
      type: d.type_depense || 'Non renseigné',
      payment_method: this.normalizePaymentMethod(d.payment_method),
      scan: d.fichier || '—',
      source: d.source || 'legacy',
      legacyStatus: d.legacy_status || 'active',
      payment_status: this.normalizeLegacyPaymentStatus(d.payment_status || d.statut || d.status),
      statut: d.legacy_status === 'reversed' ? 'Annulée' : this.paymentStatusLabel(this.normalizeLegacyPaymentStatus(d.payment_status || d.statut || d.status))
    };
  }

  private normalizeLegacyPaymentStatus(value: any): 'confirmed' | 'pending' | 'cancelled' | 'unknown' {
    const status = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (['paye','payee','paid','confirmed','regle','reglee'].includes(status)) return 'confirmed';
    if (['impaye','impayee','en attente','pending','unpaid'].includes(status)) return 'pending';
    if (['annule','annulee','reversed','cancelled','canceled'].includes(status)) return 'cancelled';
    return 'unknown';
  }
  private normalizePaymentMethod(value: any): string {
    const method = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (['cash', 'especes', 'espece', 'liquide'].includes(method)) return 'cash';
    if (['cheque', 'check'].includes(method)) return 'cheque';
    if (['transfer', 'bank_transfer', 'virement', 'virement bancaire'].includes(method)) return 'transfer';
    if (['card', 'carte', 'carte bancaire', 'tpe'].includes(method)) return 'card';
    return '';
  }
  private paymentStatusLabel(status: string): string {
    return ({ confirmed: 'Payé', pending: 'En attente', cancelled: 'Annulé', unknown: 'Statut inconnu' } as Record<string,string>)[status] || 'Statut inconnu';
  }

  onDepenseFileSelected(event: any): void {
    const file = event.target.files[0];
    if (file) this.selectedDepenseFile = file;
  }

  async saveDepense(): Promise<void> {
    if (!this.apiAuthenticated || this.financeLedgerSaving) return;
    
    // BOREAL_FINANCE_FORM_SNAPSHOT
    const value = this.depenseForm.getRawValue();
    const selectedSnapshot = this.selectedDepense
        ? { ...this.selectedDepense }
        : null;

    const normalizedAmount = String(value.depense ?? '')
        .trim()
        .replace(',', '.');

    if (
        !/^\d{1,12}(?:\.\d{1,3})?$/.test(normalizedAmount)
        || Number(normalizedAmount) <= 0
        || !value.date
    ) {
        this.popup.notify(
            'Veuillez saisir un montant positif et une date valide.',
            'error'
        );
        return;
    }

    const fileSnapshot = this.selectedDepenseFile;

    const editing=this.isEditMode;const legacyEdit=editing&&selectedSnapshot?.source==='legacy';const ledgerEdit=editing&&selectedSnapshot?.source==='ledger';
    if(editing&&!this.canEditFinanceOperation(selectedSnapshot))return;
    if(!editing&&(!this.financeLedgerWriteEnabled||!this.financeLedgerAvailable))return;
    if(this.depenseForm.invalid){this.popup.notify('Veuillez remplir les champs obligatoires.','error','Champs obligatoires');return;}
    if(fileSnapshot&&!this.financeAttachmentsEnabled){this.popup.notify('Le registre sécurisé des justificatifs n’est pas autorisé.','error');return;}
    this.financeLedgerSaving=true;
    if(!await this.popup.confirm(editing?'Enregistrer la modification financière ?':'Ajouter cette dépense au registre audité ?',editing?'Confirmer la modification':'Confirmer la dépense',editing?'Enregistrer':'Ajouter')){this.financeLedgerSaving=false;return;}
    const requestId=this.requestId();const payload={amount:normalizedAmount,date:value.date,centre:value.region,category:value.type,payment_method:value.payment_method,reference:value.numero_facture||value.fournisseur||'',description:value.description||''};const paymentStatus=String(value.payment_status||'unknown');
    this.financeLedgerSaving=true;
    const legacyValues: Record<string, unknown> = {amount:normalizedAmount,date:value.date,centre:value.region,description:value.description||'',supplier:value.fournisseur||'',invoice_number:value.numero_facture||'',expense_type:value.type||'',payment_method:value.payment_method};
    const previousPaymentStatus=String(selectedSnapshot?.payment_status||this.normalizeLegacyPaymentStatus(selectedSnapshot?.statut||selectedSnapshot?.status));
    if(legacyEdit&&paymentStatus!==previousPaymentStatus&&['confirmed','pending'].includes(paymentStatus))legacyValues['payment_status']=paymentStatus;
    const request=legacyEdit
      ? this.service.updateFinanceLegacyEntry('expense',Number(selectedSnapshot?.id),legacyValues,requestId)
      : ledgerEdit
        ? this.service.updateFinanceLedgerEntry(Number(selectedSnapshot?.ledgerId),payload,requestId)
        : this.service.createFinanceLedgerEntry({...payload,entry_type:'expense',request_id:requestId});
    request.subscribe({
      next:(response:any)=>{
        if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'La dépense n’a pas été enregistrée.','error');return;}
        const ledgerId=Number(response.id||(ledgerEdit?selectedSnapshot?.ledgerId:0));
        if(fileSnapshot){
          const source = legacyEdit ? 'legacy' : 'ledger';
          const expenseId = legacyEdit
            ? Number(selectedSnapshot?.id)
            : ledgerId;

          if (!expenseId) {
            this.financeLedgerSaving = false;
            this.closeFormModal();
            this.service.notifyFinanceChanged();
            this.popup.notify('Identifiant de depense indisponible. Verifiez le tableau avant de reessayer.', 'error');
            return;
          }

          this.service.uploadExpenseDocument(
            source, expenseId, fileSnapshot
          ).subscribe({
            next: (upload: any) => {
              this.financeLedgerSaving = false;

              if (upload?.success !== 1) {
                this.closeFormModal();
                this.service.notifyFinanceChanged();
                this.popup.notify('Depense enregistree. Reessayez le justificatif depuis Modifier.', 'error');
                return;
              }

              this.closeFormModal();
              this.service.notifyFinanceChanged();
              this.popup.notify('Depense et justificatif enregistres.', 'success');

              if (!legacyEdit && paymentStatus === 'confirmed' &&
                  (!ledgerEdit || selectedSnapshot?.ledgerStatus === 'pending')) {
                this.popup.notify('Confirmez le paiement depuis le tableau.', 'info');
              }
            },
            error: () => {
              this.financeLedgerSaving = false;
              this.closeFormModal();
              this.service.notifyFinanceChanged();
              this.popup.notify('Depense enregistree. Reessayez le justificatif depuis Modifier.', 'error');
            }
          });

          return;
        }

const transition=!legacyEdit&&ledgerId>0&&paymentStatus==='confirmed'&&this.financeLedgerConfirmEnabled&&(!ledgerEdit||selectedSnapshot?.ledgerStatus==='pending')
          ?this.service.confirmFinanceLedgerEntry(ledgerId,this.requestId())
          :!legacyEdit&&ledgerId>0&&paymentStatus==='cancelled'&&(!ledgerEdit||selectedSnapshot?.ledgerStatus==='pending')
            ?this.service.reverseFinanceLedgerEntry(ledgerId,this.requestId()):null;
        if(transition){transition.subscribe({next:(result:any)=>{this.financeLedgerSaving=false;this.service.notifyFinanceChanged();if(result?.success!==1){this.popup.notify('Dépense enregistrée en attente, mais le statut demandé n’a pas été modifié.','error');this.closeFormModal();return;}this.popup.notify('Dépense enregistrée avec statut audité.','success');this.closeFormModal();},error:(error:any)=>{this.financeLedgerSaving=false;this.service.notifyFinanceChanged();this.popup.notify(error?.error?.message||'Dépense enregistrée en attente, mais le statut demandé n’a pas pu être modifié.','error');this.closeFormModal();}});return;}
        this.service.notifyFinanceChanged();
        this.financeLedgerSaving=false;this.popup.notify(editing?'Dépense modifiée avec trace d’audit.':'Dépense enregistrée en attente de confirmation.','success');this.closeFormModal();
      },
      error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'Échec de l’enregistrement de la dépense.','error');}
    });
  }
  openAddModal(): void {
    if (!this.apiAuthenticated || !this.financeLedgerWriteEnabled || !this.financeLedgerAvailable) return;
    this.depenseForm.get('region')?.enable();
    this.isEditMode = false;
    this.selectedDepense = null;
    this.selectedDepenseFile = null;

    const today = new Date().toISOString().split('T')[0];

    this.depenseForm.reset({
      id: null,
      depense: '',
      description: '',
      date: today,
      region: this.centerFilter || 'Tunis',
      type: 'Autre',
      payment_method: '',
      fournisseur: '',
      numero_facture: '',
      payment_status: 'pending'
    });

    this.showFormModal = true;
  }

  openEditModal(depense: any): void {
    if(!this.canEditFinanceOperation(depense))return;
    this.isEditMode=true;this.selectedDepense=depense;this.loadExpenseDocument(depense);this.selectedDepenseFile=null;this.depenseForm.get('region')?.enable();
    this.depenseForm.patchValue({id:depense.id,depense:depense.amount,description:depense.description,date:String(depense.date||'').slice(0,10),region:depense.region,type:depense.type,payment_method:this.normalizePaymentMethod(depense.payment_method),fournisseur:depense.fournisseur,numero_facture:depense.numero_facture||(depense.source==='ledger'?depense.reference||'':''),payment_status:depense.payment_status || this.normalizeLegacyPaymentStatus(depense.statut || depense.status)});

    this.showFormModal=true;
  }

  canEditFinanceOperation(row:any):boolean {
    if(!this.apiAuthenticated||this.financeLedgerSaving)return false;
    if(row?.source==='ledger')return ['pending','confirmed'].includes(String(row.ledgerStatus))&&this.financeLedgerWriteEnabled;
    return row?.source==='legacy'&&row.legacyStatus!=='reversed'&&this.financeLegacyWriteEnabled;
  }

  canReverseFinanceOperation(row:any):boolean {
    if(!this.apiAuthenticated||this.financeLedgerSaving)return false;
    if(row?.source==='ledger')return ['pending','confirmed'].includes(String(row.ledgerStatus))&&this.financeLedgerWriteEnabled;
    return row?.source==='legacy'&&row.legacyStatus!=='reversed'&&this.financeLegacyWriteEnabled;
  }

  financeActionTitle(row:any,action:'edit'|'reverse'):string {
    if(row?.source==='legacy'&&!this.financeLegacyWriteEnabled)return 'Modification historique désactivée par mutation_capabilities.php.';
    if(row?.source==='ledger'&&!this.financeLedgerWriteEnabled)return 'Action désactivée par mutation_capabilities.php.';
    if(row?.legacyStatus==='reversed'||row?.ledgerStatus==='reversed')return 'Cette opération est déjà annulée.';
    return action==='edit'?'Modifier avec journalisation financière':'Supprimer avec conservation de la trace financière';
  }
  closeFormModal(): void {
    this.showFormModal = false;
    this.isEditMode = false;
    this.selectedDepense = null;
    this.depenseForm.reset({
      id: null,
      depense: '',
      description: '',
      date: '',
      region: this.centerFilter || 'Tunis',
      type: 'Autre',
      payment_method: '',
      fournisseur: '',
      numero_facture: ''
    });
    this.depenseForm.get('region')?.enable();
    this.selectedDepenseFile = null;
  }

  async deleteDepense(depense:any):Promise<void>{
    if(!this.canDeleteFinanceOperation(depense)||this.financeLedgerSaving)return;
    this.financeLedgerSaving=true;
    if(!await this.popup.confirm('Retirer cette opération de la liste active ? La ligne source sera conservée et l’action tracée.','Supprimer de la liste active','Supprimer')){this.financeLedgerSaving=false;return;}
    const requestId=this.requestId();const request=depense.source==='legacy'?this.service.reverseFinanceLegacyEntry('expense',Number(depense.id),requestId):this.service.reverseFinanceLedgerEntry(Number(depense.ledgerId),requestId);
    request.subscribe({next:(response:any)=>{if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'Le retrait a échoué.','error');return;}this.popup.notify('Opération retirée de la liste active avec trace d’audit.','success');this.statusFilter='active';this.service.notifyFinanceChanged();},error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'Le retrait de la dépense a échoué.','error');},complete:()=>{this.financeLedgerSaving=false;}});
  }

  async cancelDepense(depense:any):Promise<void>{
    if(!this.canCancelFinanceOperation(depense)||this.financeLedgerSaving)return;
    this.financeLedgerSaving=true;
    if(!await this.popup.confirm('Annuler cette opération active ? La trace financière sera conservée. Aucun motif n’est requis.','Annuler la dépense','Confirmer l’annulation')){this.financeLedgerSaving=false;return;}
    const requestId=this.requestId();const request=depense.source==='legacy'?this.service.reverseFinanceLegacyEntry('expense',Number(depense.id),requestId):this.service.reverseFinanceLedgerEntry(Number(depense.ledgerId),requestId);
    request.subscribe({next:(response:any)=>{if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'L’annulation a échoué.','error');return;}this.popup.notify('Dépense annulée avec trace d’audit.','success');this.statusFilter='active';this.service.notifyFinanceChanged();},error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'L’annulation de la dépense a échoué.','error');},complete:()=>{this.financeLedgerSaving=false;}});
  }

  async confirmDepense(depense: any): Promise<void> {
    if(depense?.source!=='ledger'||depense.ledgerStatus!=='pending'||!this.financeLedgerConfirmEnabled||this.financeLedgerSaving)return;
    this.financeLedgerSaving=true;
    if(!await this.popup.confirm('Confirmer cette depense en attente ?','Confirmer la depense','Confirmer')){this.financeLedgerSaving=false;return;}
    this.service.confirmFinanceLedgerEntry(Number(depense.ledgerId),this.requestId()).subscribe({next:(response:any)=>{if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'La confirmation a echoue.','error');return;}this.popup.notify('Depense confirmee.','success');this.service.notifyFinanceChanged();},error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'La confirmation de cette depense a echoue.','error');},complete:()=>{this.financeLedgerSaving=false;}});
  }

  private loadExpenseDocument(dep: any, silent = false): void {
    if (!dep) return;

    const source = dep.source === 'ledger' ? 'ledger' : 'legacy';
    const id = Number(source === 'ledger' ? dep.ledgerId : dep.id);

    if (!id) return;

    this.service.getExpenseDocument(source, id).subscribe({
      next: (r: any) => {
        if (r?.success === 1 && r.document) {
          dep.expenseDocument = r.document;
          dep.scan = r.document.original_name;
        }
      },
      error: () => {
        if (!silent) this.popup.notify('Justificatif indisponible.', 'error');
      }
    });
  }

  private fetchScan(dep: any): Promise<Blob> {
    if (!dep?.scan || dep.scan === '\u2014') {
      return Promise.reject(new Error('Justificatif absent'));
    }

    const endpoint = dep.expenseDocument ? 'expense_documents.php?source=' + encodeURIComponent(dep.source) + '&expense_id=' + encodeURIComponent(dep.source === 'ledger' ? dep.ledgerId : dep.id) : dep.source === 'ledger'
      ? 'finance_attachments.php?id=' + encodeURIComponent(dep.attachmentId)
      : 'downloadDepenseFile.php?id=' + encodeURIComponent(dep.id);

    return fetch(this.service.baseUrl + 'api/' + endpoint, {
      credentials: 'include',
      cache: 'no-store'
    }).then(response => {
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      return response.blob();
    }).then(blob => {
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(blob.type)) {
        throw new Error('Format invalide');
      }
      return blob;
    });
  }

  downloadScan(dep: any): void {
    this.fetchScan(dep).then(blob => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = String(dep.scan).split('/').pop() || 'justificatif.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }).catch(() => {
      this.popup.notify('Telechargement impossible.', 'error');
    });
  }

  viewScan(dep: any): void {
    const preview = window.open('about:blank', '_blank');
    if (!preview) {
      this.popup.notify('Autorisez les fenetres de visualisation.', 'error');
      return;
    }

    preview.opener = null;

    this.fetchScan(dep).then(blob => {
      const url = URL.createObjectURL(blob);
      if (preview.closed) {
        URL.revokeObjectURL(url);
        return;
      }
      preview.location.replace(url);
      const timer = setInterval(() => {
        if (preview.closed) {
          URL.revokeObjectURL(url);
          clearInterval(timer);
        }
      }, 1000);
    }).catch(() => {
      preview.close();
      this.popup.notify('Visualisation impossible.', 'error');
    });
  }

  openDetailsModal(depense: any): void {
    this.selectedDepense = depense;
    this.showDetailsModal = true; this.loadExpenseDocument(depense);
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
  }

  applyFilters(): void {
    const q = (this.searchText || '').toLowerCase().trim();

    this.filteredDepenses = this.depenses.filter((d: any) => {
      const matchSearch =
        !q ||
        String(d.num || '').toLowerCase().includes(q) ||
        String(d.amount || '').toLowerCase().includes(q) ||
        String(d.region || '').toLowerCase().includes(q) ||
        String(d.description || '').toLowerCase().includes(q) ||
        String(d.type || '').toLowerCase().includes(q) ||
        String(d.date || '').toLowerCase().includes(q);

      return matchSearch &&
        (!this.centerFilter || d.region === this.centerFilter) &&
        (!this.typeFilter || d.type === this.typeFilter) &&
        this.isInPeriod(d.date) &&
        (this.statusFilter === 'all' || (this.statusFilter === 'cancelled'
          ? this.financeStatus(d) === 'reversed' : this.financeStatus(d) !== 'reversed'));
    });

 setTimeout(() => {
      this.renderTypeChart();
  },50);

  }

  setPeriod(period: PeriodFilter): void {
    this.selectedPeriod = period;
    if (period !== 'custom') this.showCustomDates = false;
    this.applyFilters();
    this.loadPaymentTotals();
  }

  toggleCustomFilter(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = !this.showCustomDates;
    this.applyFilters();
    this.loadPaymentTotals();
  }

  applyCustomFilter(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = false;
    this.applyFilters();
    this.loadPaymentTotals();
  }

  isInPeriod(dateStr: string): boolean {
    if (!dateStr || this.selectedPeriod === 'all') return true;
    const d = new Date(dateStr);
    const today = new Date();
    if (Number.isNaN(d.getTime())) return true;

    if (this.selectedPeriod === 'today') return d.toISOString().split('T')[0] === today.toISOString().split('T')[0];
    if (this.selectedPeriod === 'month') return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
    if (this.selectedPeriod === 'year') return d.getFullYear() === today.getFullYear();
    if (this.selectedPeriod === 'custom') {
      if (!this.customStart || !this.customEnd) return true;
      return d >= new Date(this.customStart) && d <= new Date(this.customEnd);
    }
    return true;
  }

  guessType(text: string): string {
    const t = String(text || '').toLowerCase();
    if (t.includes('steg')) return 'STEG';
    if (t.includes('sonede')) return 'SONEDE';
    if (t.includes('marketing') || t.includes('pub') || t.includes('ads')) return 'Marketing';
    if (t.includes('fuel') || t.includes('transport') || t.includes('essence')) return 'Car fuel / Transport';
    return 'Autre';
  }

  toNumber(value: any): number {
    const n = Number(String(value ?? 0).replace(',', '.').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  hasAmount(value: any): boolean {
    if (value === null || value === undefined || String(value).trim() === '') return false;
    const normalized = String(value).replace(',', '.').replace(/[^\d.-]/g, '');
    return normalized !== '' && Number.isFinite(Number(normalized));
  }

  formatRecordMoney(value: any): string {
    return this.hasAmount(value) ? `${this.formatMoney(value)} DT` : 'Indisponible';
  }

  formatMoney(value: any): string {
    return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(this.toNumber(value));
  }

  formatAvailableMoney(value: any, available: boolean = this.depensesAvailable): string { return available ? `${this.formatMoney(value)} DT` : 'Indisponible'; }
  formatAvailableStatusMoney(value: any): string { return !this.depensesAvailable ? 'Indisponible' : this.depenseStatusAvailable ? this.formatAvailableMoney(value) : 'Non renseigné'; }

  formatHeaderDate(): string {
    return new Date().toLocaleDateString('fr-FR', {
      weekday: 'short',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  getFrenchDay(dateValue: string): string {
    const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    const d = new Date(dateValue);
    return Number.isNaN(d.getTime()) ? '' : days[d.getDay()];
  }

  totalByCenter(center: string): number {
    return this.filteredDepenses.filter((d: any) => d.region === center && this.isCountable(d)).reduce((sum, d) => sum + this.toNumber(d.amount), 0);
  }

  private loadPaymentTotals(): void {
    if (!this.apiAuthenticated) return;
    if (this.selectedPeriod === 'custom' && (!this.customStart || !this.customEnd || this.customStart > this.customEnd)) {
      for (const centre of this.centers) this.paymentTotalsByCentre[centre] = null;
      return;
    }
    const range = financePeriodRange(this.selectedPeriod, this.customStart, this.customEnd);
    for (const centre of this.centers) {
      this.paymentTotalsByCentre[centre] = null;
      this.service.getdepense(centre, range.from, range.to).subscribe({
        next: (response: any) => this.paymentTotalsByCentre[centre] = response?.success === 1 && response?.payment_totals ? response.payment_totals : null,
        error: () => this.paymentTotalsByCentre[centre] = null
      });
    }
  }

  financeMetricAmount(center: string, status: 'active' | 'confirmed' | 'pending' | 'reversed' | 'unknown'): number | null {
    const totals = this.paymentTotalsByCentre[center];
    if (!totals) return null;
    const key = status === 'active' ? 'active_amount' : status === 'confirmed' ? 'confirmed_amount' : status === 'pending' ? 'pending_amount' : null;
    return key ? this.toNumber(totals[key]) : null;
  }
  financeOperationCount(center: string): number | null { const totals = this.paymentTotalsByCentre[center]; return totals ? Number(totals.active_count) : null; }
  formatKpiAmount(value: number | null): string { return value === null ? 'Non renseigné' : `${this.formatMoney(value)} DT`; }

  canDeleteFinanceOperation(row: any): boolean {
    if (!this.apiAuthenticated || this.financeLedgerSaving || this.financeStatus(row) === 'reversed') return false;
    if (row?.source === 'ledger') return ['pending','confirmed'].includes(String(row.ledgerStatus)) && this.financeLedgerWriteEnabled;
    return row?.source === 'legacy' && this.financeLegacyWriteEnabled;
  }

  canCancelFinanceOperation(row: any): boolean {
    if (!this.apiAuthenticated || this.financeLedgerSaving || this.financeStatus(row) === 'reversed') return false;
    if (row?.source === 'ledger') return this.financeLedgerWriteEnabled;
    return row?.source === 'legacy' && this.financeLegacyWriteEnabled;
  }

  get totalDepenses(): number {
    return this.filteredDepenses.filter((d: any) => this.isCountable(d)).reduce((sum, d) => sum + this.toNumber(d.amount), 0);
  }

  totalByType(type: string): number {
    return this.filteredDepenses.filter((d: any) => d.type === type && this.isCountable(d)).reduce((sum, d) => sum + this.toNumber(d.amount), 0);
  }

centerBarHeight(center: string): number {
  const value = this.totalByCenter(center);

  const max = Math.max(
    this.totalByCenter('Tunis'),
    this.totalByCenter('Sousse'),
    this.totalByCenter('Sfax'),
    1
  );

  return value <= 0 ? 4 : Math.max(10, (value / max) * 220);
}
  getCenterClass(region: string): string {
    return 'badge-' + String(region || 'tunis').toLowerCase();
  }

  getTypeClass(type: string): string {
    return 'type-' + String(type || 'autre').toLowerCase().replaceAll(' ', '-').replaceAll('/', '-');
  }

  getStatusClass(statut: string): string {
  const s = String(statut || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

  if (['impaye', 'impayee', 'en attente', 'unpaid', 'pending'].includes(s)) {
    return 'status-unpaid';
  }

  if (['partial', 'partiel', 'partiellement paye'].includes(s)) {
    return 'status-partial';
  }

  if (['paye', 'payee', 'paid', 'confirmed', 'regle', 'reglee'].includes(s)) return 'status-paid';
  if (['annule', 'annulee', 'reversed', 'cancelled', 'canceled'].includes(s)) return 'status-cancelled';
  return 'status-unknown';
}

totalByCenterAndStatus(center: string, statut: string): number {
  return this.filteredDepenses
    .filter((d: any) =>
      d.region === center && this.isCountable(d) &&
      String(d.statut || '').trim() === statut
    )
    .reduce((sum, d) => sum + this.toNumber(d.amount), 0);
}
chartTooltip = {
  visible: false,
  x: 0,
  y: 0,
  month: '',
  center: '',
  amount: 0,
  color: ''
};

showChartTooltip(event: MouseEvent, month: string, center: string, amount: number, color: string): void {
  this.chartTooltip = {
    visible: true,
    x: event.clientX + 12,
    y: event.clientY - 55,
    month,
    center,
    amount,
    color
  };
}

hideChartTooltip(): void {
  this.chartTooltip.visible = false;
}

monthlyExpense(center: string, monthIndex: number): number {
  return this.filteredDepenses
    .filter((d: any) => {
      if (!this.isCountable(d)) return false;
      const date = new Date(d.date);
      return d.region === center && date.getMonth() === monthIndex;
    })
    .reduce((sum: number, d: any) => sum + this.toNumber(d.amount), 0);
}
months = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

monthlyExpenseHeight(center: string, monthIndex: number): number {

  const value = this.monthlyExpense(center, monthIndex);

  const max = Math.max(
    ...this.months.flatMap((m, i) => [
      this.monthlyExpense('Tunis', i),
      this.monthlyExpense('Sousse', i),
      this.monthlyExpense('Sfax', i)
    ]),
    1
  );

  return value <= 0 ? 4 : Math.max(8, (value / max) * 220);
}
loadAdmin(): void {
  this.service.getSignladmin(1).subscribe({
    next: (res: any) => {

      const admin = res?.data || {};

      this.logo = admin.logo || '';
      this.photo = admin.img || '';

    },
    error: () => { this.logo = ''; this.photo = ''; }
  });
}


centerChart: any;

activeExpenseTypes() {
  if (!this.depensesAvailable || !this.depenseAmountsAvailable) return [];

  return this.expenseTypes
    .filter(t => this.totalByType(t.name) > 0)
    .sort((a,b) => this.totalByType(b.name) - this.totalByType(a.name));
}

expenseChartTotal(): number {
  return this.expenseTypes.reduce(
    (sum,t) => sum + this.totalByType(t.name), 0
  );
}

expenseTypePercent(name: string): number {
  const total = this.expenseChartTotal();
  return total > 0 ? this.totalByType(name) / total * 100 : 0;
}

renderTypeChart(): void {
  if (typeof document === 'undefined') return;

  const canvas = document.getElementById('expenseTypeChart') as HTMLCanvasElement;
  const centerCanvas = document.getElementById('expenseCenterChart') as HTMLCanvasElement;

  if (this.typeChart) {
    this.typeChart.destroy();
    this.typeChart = null;
  }

  if (this.centerChart) {
    this.centerChart.destroy();
    this.centerChart = null;
  }

  const available = this.depensesAvailable && this.depenseAmountsAvailable;

  if (canvas) {
    const types = this.activeExpenseTypes();

    this.typeChart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: types.map(t => t.name),
        datasets: [{
          data: types.map(t => this.totalByType(t.name)),
          backgroundColor: types.map(t => t.color),
          borderColor: '#ffffff',
          borderWidth: 4,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '74%',
        layout: { padding: 12 },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0A2342',
            padding: 12,
            cornerRadius: 10,
            callbacks: {
              label: (context: any) =>
                context.label + ': ' + this.formatMoney(context.raw) + ' DT'
            }
          }
        }
      }
    });
  }

  if (centerCanvas) {
    this.centerChart = new Chart(centerCanvas, {
      type: 'bar',
      data: {
        labels: this.months,
        datasets: [
          {
            label: 'Tunis',
            data: this.months.map((m,i) => available ? this.monthlyExpense('Tunis',i) : null),
            backgroundColor: '#7C3AED',
            borderRadius: 6,
            maxBarThickness: 20
          },
          {
            label: 'Sousse',
            data: this.months.map((m,i) => available ? this.monthlyExpense('Sousse',i) : null),
            backgroundColor: '#0284C7',
            borderRadius: 6,
            maxBarThickness: 20
          },
          {
            label: 'Sfax',
            data: this.months.map((m,i) => available ? this.monthlyExpense('Sfax',i) : null),
            backgroundColor: '#D97706',
            borderRadius: 6,
            maxBarThickness: 20
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0A2342',
            cornerRadius: 10,
            padding: 12,
            callbacks: {
              label: (context: any) =>
                context.dataset.label + ': ' + this.formatMoney(context.raw) + ' DT'
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: '#64748b',
              font: { size: 11 }
            }
          },
          y: {
            beginAtZero: true,
            grid: { color: '#e8eef4' },
            ticks: {
              color: '#64748b',
              callback: (value: any) =>
                Number(value).toLocaleString('fr-TN') + ' DT'
            }
          }
        }
      }
    });
  }
}
ngOnDestroy(): void {
  if (this.centerChart) { this.centerChart.destroy(); this.centerChart = null; }

  if (this.typeChart) {
    this.typeChart.destroy();
    this.typeChart = null;
  }

  this.chartTooltip.visible = false;

  this.showFormModal = false;
  this.showDetailsModal = false;
  this.centerSubscription?.unsubscribe();
  this.authSubscription?.unsubscribe();
  this.financeRefreshSubscription?.unsubscribe();
}

onCenterFilterChange(value: string): void { this.centerFilter = this.centerContext.setSelectedCentre(value); this.applyFilters(); }
}

