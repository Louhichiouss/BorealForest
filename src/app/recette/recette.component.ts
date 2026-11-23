import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { FormBuilder, Validators } from '@angular/forms';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';

type PeriodFilter = 'today' | 'month' | 'year' | 'all' | 'custom';

@Component({
  selector: 'app-recette',
  templateUrl: './recette.component.html',
  styleUrls: ['./recette.component.css']
})
export class RecetteComponent implements OnInit, OnDestroy {
  readonly historicalFinanceReadOnly = true;
  financeLedgerAvailable = false;
  financeLedgerWriteEnabled = false;
  financeLedgerConfirmEnabled = false;
  financeLedgerLoading = false;
  financeLedgerSaving = false;
  financeLedgerMessage = '';
  recettesUnavailableMessage = '';
  depensesUnavailableMessage = '';
  recettesAvailable = false;
  depensesAvailable = false;
  recetteStatusAvailable = false;
  depenseStatusAvailable = false;
  recetteAmountsAvailable = false;
  depenseAmountsAvailable = false;
  apiAuthenticated = false;
  recettes: any[] = [];
  depenses: any[] = [];
  filteredRecettes: any[] = [];

logo = '';
photo = '';
  searchText = '';
  centerFilter = '';
  paymentFilter = '';

  selectedPeriod: PeriodFilter = 'month';
  showCustomDates = false;
  customStart = '';
  customEnd = '';

  selectedYear = new Date().getFullYear();
  months = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

  showFormModal = false;
  showDetailsModal = false;
  isEditMode = false;
  selectedRecette: any = null;

  recetteForm = this.fb.group({
    id: [null],
    recette: ['', Validators.required],
    date: ['', Validators.required],
    jour: ['', Validators.required],
    region: ['', Validators.required],
    moyen: ['Espèces'],
    statut: ['Reçu'],
    notes: ['']
  });

  constructor(
    private appcomponent: AppComponent,
    private service: ServiceService,
    private fb: FormBuilder,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService
  ) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;

  onApiAuthenticated(): void { this.loadMutationCapabilities(); this.loadRecettes(); this.loadDepenses(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.financeLedgerAvailable = false; this.financeLedgerWriteEnabled = false; this.financeLedgerConfirmEnabled = false; this.financeLedgerLoading = false; this.financeLedgerSaving = false; this.recettesAvailable = false; this.depensesAvailable = false; this.recetteStatusAvailable = false; this.depenseStatusAvailable = false; this.recetteAmountsAvailable = false; this.depenseAmountsAvailable = false; this.recettes = []; this.depenses = []; this.filteredRecettes = []; this.showFormModal = false; this.showDetailsModal = false; }

  ngOnInit(): void {
  this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => { this.centerFilter = center; this.applyFilters(); });
  this.authSubscription = this.authState.user$.subscribe(user => {
    if (user) { this.apiAuthenticated = true; this.loadAdmin(); this.loadMutationCapabilities(); this.loadRecettes(); this.loadDepenses(); }
    else this.onApiLoggedOut();
  });

  this.selectedPeriod = 'month';
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); }

  onCenterFilterChange(value: string): void { this.centerFilter = this.centerContext.setSelectedCentre(value); this.applyFilters(); }

  formatHeaderDate(): string {
    return new Date().toLocaleDateString('fr-FR', {
      weekday: 'short',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  loadRecettes(): void {
    this.service.getrecette().subscribe({ next: (result: any) => {
      const rows = result?.data || result || [];
      this.recettesAvailable = Number(result?.success) === 1 && Array.isArray(rows);
      this.recetteAmountsAvailable = Number(result?.success) === 1 && Array.isArray(rows) && rows.every((r: any) => this.hasAmount(r.recette ?? r.Recette ?? r.amount ?? r.montant));
      this.recetteStatusAvailable = Array.isArray(result?.columns) && result.columns.includes('statut');
      this.recettesUnavailableMessage = this.recettesAvailable ? '' : String(result?.message || 'Données historiques indisponibles.');
      this.recettes = rows
        .map((r: any) => this.normalizeRecette(r))
        .sort((a: any, b: any) => {
          return String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id || 0) - Number(a.id || 0);
        });

      this.applyFilters();
      this.loadFinanceLedger('receipt');
    }, error: (error: any) => { this.recettesAvailable = false; this.recetteAmountsAvailable = false; this.recetteStatusAvailable = false; this.recettes = []; this.recettesUnavailableMessage = `Lecture des recettes impossible (HTTP ${error?.status || 'inconnu'}).`; this.applyFilters(); } });
  }

  loadDepenses(): void {
    this.service.getdepense().subscribe({ next: (result: any) => {
      const rows = result?.data || result || [];
      this.depensesAvailable = Number(result?.success) === 1 && Array.isArray(rows);
      this.depenseAmountsAvailable = Number(result?.success) === 1 && Array.isArray(rows) && rows.every((d: any) => this.hasAmount(d.depense ?? d.Depense ?? d.amount ?? d.montant));
      this.depenseStatusAvailable = Array.isArray(result?.columns) && result.columns.includes('statut');
      this.depensesUnavailableMessage = this.depensesAvailable ? '' : String(result?.message || 'Données historiques indisponibles.');
      this.depenses = rows.map((d: any) => this.normalizeDepense(d));
      this.applyFilters();
      this.loadFinanceLedger('expense');
    }, error: (error: any) => { this.depensesAvailable = false; this.depenseAmountsAvailable = false; this.depenseStatusAvailable = false; this.depenses = []; this.depensesUnavailableMessage = `Lecture des dépenses impossible (HTTP ${error?.status || 'inconnu'}).`; } });
  }

  private loadMutationCapabilities(): void {
    this.service.getMutationCapabilities().subscribe({
      next: (response: any) => {
        this.financeLedgerWriteEnabled = response?.success === 1 && response?.capabilities?.financeLedger === true;
        this.financeLedgerConfirmEnabled = response?.success === 1 && response?.capabilities?.financeLedgerConfirm === true;
      },
      error: () => { this.financeLedgerWriteEnabled = false; this.financeLedgerConfirmEnabled = false; }
    });
  }

  private loadFinanceLedger(type: 'receipt' | 'expense'): void {
    if (!this.apiAuthenticated) return;
    this.financeLedgerLoading = true;
    this.service.getFinanceLedger(type).subscribe({
      next: (response: any) => {
        if (response?.success !== 1) throw new Error('Finance ledger response invalid');
        this.financeLedgerAvailable = response?.available === true;
        const rows = Array.isArray(response?.data) ? response.data : [];
        const mapped = rows.map((entry: any) => this.normalizeLedgerEntry(entry, type));
        if (type === 'receipt') this.recettes = [...this.recettes.filter((row: any) => row.source !== 'ledger'), ...mapped];
        else this.depenses = [...this.depenses.filter((row: any) => row.source !== 'ledger'), ...mapped];
        this.financeLedgerMessage = this.financeLedgerAvailable ? '' : 'Le registre des nouvelles écritures n’est pas disponible.';
        this.applyFilters();
      },
      error: (error: any) => { this.financeLedgerAvailable = false; this.financeLedgerLoading = false; this.financeLedgerMessage = `Registre financier indisponible (HTTP ${error?.status || 'inconnu'}).`; },
      complete: () => { this.financeLedgerLoading = false; }
    });
  }

  private normalizeLedgerEntry(entry: any, type: 'receipt' | 'expense'): any {
    const status = String(entry?.status || 'pending');
    const date = String(entry?.effective_at || '').slice(0, 10);
    return type === 'receipt' ? {
      ...entry, source: 'ledger', ledgerId: Number(entry.id), id: `ledger-${entry.id}`, num: entry.reference || `REG-${entry.id}`,
      amount: this.toNumber(entry.amount), recette: this.toNumber(entry.amount), amountAvailable: true, date, jour: this.getFrenchDay(date),
      region: entry.centre, moyen: entry.payment_method || 'Non renseigné', statut: status === 'confirmed' ? 'Reçu' : status === 'reversed' ? 'Annulé' : 'En attente',
      ledgerStatus: status, notes: entry.description || entry.category || '—'
    } : {
      ...entry, source: 'ledger', ledgerId: Number(entry.id), id: `ledger-${entry.id}`, num: entry.reference || `REG-DEP-${entry.id}`,
      amount: this.toNumber(entry.amount), depense: this.toNumber(entry.amount), amountAvailable: true, date, jour: this.getFrenchDay(date),
      region: entry.centre, type: entry.category || 'Autre', fournisseur: entry.reference || entry.category || 'Non renseigné',
      statut: status === 'confirmed' ? 'Payé' : status === 'reversed' ? 'Annulé' : 'En attente', ledgerStatus: status,
      description: entry.description || entry.category || '—', scan: '—'
    };
  }

  private isCountable(row: any): boolean { return row?.source !== 'ledger' || row?.ledgerStatus === 'confirmed'; }

  private requestId(): string { return `ui-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`; }

  normalizeRecette(r: any): any {
    const rawAmount = r.recette ?? r.Recette ?? r.amount ?? r.montant;
    const amountAvailable = this.hasAmount(rawAmount);
    const amount = amountAvailable ? this.toNumber(rawAmount) : 0;
    return {
      ...r,
      id: r.id,
      amountAvailable,
      num: r.num || r.numero || `REC-${String(r.id || '').padStart(3, '0')}`,
      amount,
      recette: amount,
      date: r.date || r.Date || '',
      jour: r.jour || r.Jour || '',
      region: r.region || r.Region || r.centre || r.center || 'Non renseigné',
      moyen: r.moyen || r.mode || r.payment || 'Non renseigné',
      statut: r.statut || r.status || 'Non renseigné',
      notes: r.notes || '—'
    };
  }

  normalizeDepense(d: any): any {
    const rawAmount = d.depense ?? d.Depense ?? d.amount ?? d.montant;
    const amountAvailable = this.hasAmount(rawAmount);
    return {
      ...d,
      amount: amountAvailable ? this.toNumber(rawAmount) : 0,
      amountAvailable,
      date: d.date || d.Date || '',
      region: d.region || d.Region || d.centre || d.center || 'Non renseigné',
      statut: d.statut || d.status || 'Non renseigné',
      type: d.type_depense || d.type || 'Non renseigné'
    };
  }

  toNumber(value: any): number {
    if (value === null || value === undefined) return 0;
    const n = Number(String(value).replace(',', '.').replace(/[^\d.-]/g, ''));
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
    return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(this.toNumber(value));
  }

  formatAvailableMoney(value: any, available: boolean): string { return available ? `${this.formatMoney(value)} DT` : 'Indisponible'; }
  formatAvailableStatusMoney(value: any, available: boolean): string { return !this.recettesAvailable ? 'Indisponible' : available ? this.formatAvailableMoney(value, true) : 'Non renseigné'; }

  setPeriod(period: PeriodFilter): void {
    this.selectedPeriod = period;
    if (period !== 'custom') {
      this.showCustomDates = false;
    }
    this.applyFilters();
  }

  toggleCustomFilter(): void {
    if (this.selectedPeriod === 'custom' && this.showCustomDates) {
      this.showCustomDates = false;
      return;
    }

    this.selectedPeriod = 'custom';
    this.showCustomDates = true;
    this.applyFilters();
  }

  applyCustomFilter(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = false;
    this.applyFilters();
  }

  isInPeriod(dateStr: string): boolean {
    if (!dateStr || this.selectedPeriod === 'all') return true;

    const d = new Date(dateStr);
    const today = new Date();
    if (Number.isNaN(d.getTime())) return true;

    if (this.selectedPeriod === 'today') {
      return d.toISOString().split('T')[0] === today.toISOString().split('T')[0];
    }

    if (this.selectedPeriod === 'month') {
      return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
    }

    if (this.selectedPeriod === 'year') {
      return d.getFullYear() === today.getFullYear();
    }

    if (this.selectedPeriod === 'custom') {
      if (!this.customStart || !this.customEnd) return true;
      return d >= new Date(this.customStart) && d <= new Date(this.customEnd);
    }

    return true;
  }

  applyFilters(): void {
    const q = (this.searchText || '').toLowerCase().trim();

    this.filteredRecettes = this.recettes.filter((r: any) => {
      const matchSearch =
        !q ||
        String(r.num || '').toLowerCase().includes(q) ||
        String(r.amount || '').toLowerCase().includes(q) ||
        String(r.region || '').toLowerCase().includes(q) ||
        String(r.date || '').toLowerCase().includes(q) ||
        String(r.jour || '').toLowerCase().includes(q) ||
        String(r.moyen || '').toLowerCase().includes(q);

      const matchCenter = !this.centerFilter || r.region === this.centerFilter;
      const matchPayment = !this.paymentFilter || r.moyen === this.paymentFilter;
      const matchPeriod = this.isInPeriod(r.date);

      return matchSearch && matchCenter && matchPayment && matchPeriod;
    });
  }

  resetFilters(): void {
    this.searchText = '';
    this.centerFilter = '';
    this.paymentFilter = '';
    this.selectedPeriod = 'all';
    this.showCustomDates = false;
    this.customStart = '';
    this.customEnd = '';
    this.applyFilters();
  }

  openAddModal(): void {
    this.isEditMode = false;
    this.selectedRecette = null;
    const today = new Date().toISOString().split('T')[0];

    this.recetteForm.reset({
      id: null,
      recette: '',
      date: today,
      jour: this.getFrenchDay(today),
      region: 'Tunis',
      moyen: 'Espèces',
      statut: 'Reçu',
      notes: ''
    });

    this.showFormModal = true;
  }

  openEditModal(recette: any): void {
    if (recette?.source !== 'ledger' || recette?.ledgerStatus !== 'pending' || !this.financeLedgerWriteEnabled) return;
    this.isEditMode = true;
    this.selectedRecette = recette;

    this.recetteForm.patchValue({
      id: recette.id,
      recette: recette.amount,
      date: recette.date,
      jour: recette.jour,
      region: recette.region,
      moyen: recette.moyen,
      statut: recette.statut,
      notes: recette.notes
    });

    this.showFormModal = true;
  }

openDetailsModal(recette: any): void {
  this.selectedRecette = recette;
  this.showDetailsModal = true;
}





  closeFormModal(): void {
    this.showFormModal = false;
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
  }

  onDateChange(): void {
    const date = this.recetteForm.value.date;
    if (date) this.recetteForm.patchValue({ jour: this.getFrenchDay(date) });
  }

  saveRecette(): void {
    if (!this.apiAuthenticated || !this.financeLedgerWriteEnabled || !this.financeLedgerAvailable || this.financeLedgerSaving) return;
    if (this.recetteForm.invalid) { alert('Veuillez remplir tous les champs obligatoires.'); return; }
    const payload: any = { amount: this.recetteForm.value.recette, date: this.recetteForm.value.date, centre: this.recetteForm.value.region, payment_method: this.recetteForm.value.moyen, category: 'Recette centre', description: this.recetteForm.value.notes || '', reference: '' };
    this.financeLedgerSaving = true;
    const request = this.isEditMode && this.selectedRecette?.source === 'ledger'
      ? this.service.updateFinanceLedgerEntry(Number(this.selectedRecette.ledgerId), payload, this.requestId())
      : this.service.createFinanceLedgerEntry({ ...payload, entry_type: 'receipt', request_id: this.requestId() });
    request.subscribe({
      next: (response: any) => {
        if (response?.success !== 1) { alert('La recette n’a pas été enregistrée.'); return; }
        alert(this.isEditMode ? 'Écriture modifiée.' : 'Recette enregistrée en attente de confirmation.');
        this.closeFormModal(); this.loadFinanceLedger('receipt');
      },
      error: () => { this.financeLedgerSaving = false; alert('La recette n’a pas pu être enregistrée.'); },
      complete: () => { this.financeLedgerSaving = false; }
    });
  }

  deleteRecette(recette: any): void {
    if (recette?.source !== 'ledger' || !this.financeLedgerWriteEnabled || !confirm('Corriger cette écriture par une annulation ?')) return;
    this.financeLedgerSaving = true;
    this.service.reverseFinanceLedgerEntry(Number(recette.ledgerId), this.requestId()).subscribe({
      next: (response: any) => { if (response?.success !== 1) { alert('La correction a échoué.'); return; } this.loadFinanceLedger('receipt'); },
      error: () => { this.financeLedgerSaving = false; alert('La correction de cette écriture a échoué.'); },
      complete: () => { this.financeLedgerSaving = false; }
    });
  }

  confirmRecette(recette: any): void {
    if (recette?.source !== 'ledger' || recette.ledgerStatus !== 'pending' || !this.financeLedgerConfirmEnabled) return;
    this.financeLedgerSaving = true;
    this.service.confirmFinanceLedgerEntry(Number(recette.ledgerId), this.requestId()).subscribe({
      next: (response: any) => { if (response?.success !== 1) { alert('La confirmation a échoué.'); return; } this.loadFinanceLedger('receipt'); },
      error: () => { this.financeLedgerSaving = false; alert('La confirmation de cette recette a échoué.'); },
      complete: () => { this.financeLedgerSaving = false; }
    });
  }
  getFrenchDay(dateValue: string): string {
    const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return '';
    return days[d.getDay()];
  }

  totalByCenter(center: string): number {
    return this.filteredRecettes
      .filter((r: any) => r.region === center && this.isCountable(r))
      .reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0);
  }

  totalDepenseByCenter(center: string): number {
    return this.depenses
      .filter((d: any) => d.region === center && this.isInPeriod(d.date) && this.isCountable(d))
      .reduce((sum: number, d: any) => sum + this.toNumber(d.amount), 0);
  }

  get totalRecettes(): number {
    return this.filteredRecettes.filter((r: any) => this.isCountable(r)).reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0);
  }

  get totalDepenses(): number {
    return this.depenses
      .filter((d: any) => this.isInPeriod(d.date) && this.isCountable(d))
      .reduce((sum: number, d: any) => sum + this.toNumber(d.amount), 0);
  }

  get netProfit(): number {
    return this.totalRecettes - this.totalDepenses;
  }

  monthlyRevenue(monthIndex: number): number {
    return this.recettes
      .filter((r: any) => {
        if (!this.isCountable(r)) return false;
        const d = new Date(r.date);
        return !Number.isNaN(d.getTime()) &&
          d.getFullYear() === Number(this.selectedYear) &&
          d.getMonth() === monthIndex;
      })
      .reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0);
  }

  monthlyExpense(monthIndex: number): number {
    return this.depenses
      .filter((d: any) => {
        const dt = new Date(d.date);
        return !Number.isNaN(dt.getTime()) &&
          dt.getFullYear() === Number(this.selectedYear) &&
          dt.getMonth() === monthIndex;
      })
      .reduce((sum: number, d: any) => sum + this.toNumber(d.amount), 0);
  }

  maxMonthly(): number {
    const values = this.months.flatMap((_, i) => [this.monthlyRevenue(i), this.monthlyExpense(i)]);
    return Math.max(...values, 100);
  }

  revenueBarHeight(i: number): number {
    const v = this.monthlyRevenue(i);
    return v <= 0 ? 4 : Math.max(8, (v / this.maxMonthly()) * 170);
  }

  expenseBarHeight(i: number): number {
    const v = this.monthlyExpense(i);
    return v <= 0 ? 4 : Math.max(8, (v / this.maxMonthly()) * 170);
  }

  centerBarHeight(center: string): number {
    const max = Math.max(this.totalByCenter('Tunis'), this.totalByCenter('Sousse'), this.totalByCenter('Sfax'), 100);
    const v = this.totalByCenter(center);
    return v <= 0 ? 4 : Math.max(10, (v / max) * 180);
  }

  getCenterClass(region: string): string {
    return 'badge-' + String(region || 'tunis').toLowerCase();
  }





monthlyCenterHeight(center: string, monthIndex: number): number {
  const total = this.recettes
    .filter((r: any) => {
      if (!this.isCountable(r)) return false;
      const d = new Date(r.date);
      return !Number.isNaN(d.getTime()) &&
        d.getFullYear() === Number(this.selectedYear) &&
        d.getMonth() === monthIndex &&
        r.region === center;
    })
    .reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0);

  const max = Math.max(
    ...['Tunis', 'Sousse', 'Sfax'].flatMap((c: string) =>
      this.months.map((_: any, i: number) =>
        this.recettes
          .filter((r: any) => {
            const d = new Date(r.date);
            return !Number.isNaN(d.getTime()) &&
              d.getFullYear() === Number(this.selectedYear) &&
              d.getMonth() === i &&
              r.region === c;
          })
          .reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0)
      )
    ),
    1
  );

  return total <= 0 ? 4 : Math.max(6, (total / max) * 180);
}

monthlyCenterTotal(center: string, monthIndex: number): number {
  return this.recettes
    .filter((r: any) => {
      if (!this.isCountable(r)) return false;
      const d = new Date(r.date);

      return (
        !isNaN(d.getTime()) &&
        d.getFullYear() === Number(this.selectedYear) &&
        d.getMonth() === monthIndex &&
        r.region === center
      );
    })
    .reduce((sum: number, r: any) => {
      return sum + Number(r.recette || r.amount || 0);
    }, 0);
}
tooltip = {
  visible:false,
  x:0,
  y:0,
  center:'',
  month:'',
  amount:0
};

showTooltip(
  event:any,
  center:string,
  month:string,
  amount:number
){
  this.tooltip = {
    visible:true,
    x:event.pageX + 10,
    y:event.pageY - 60,
    center:center,
    month:month,
    amount:amount
  };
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

showChartTooltip(
  event: MouseEvent,
  month: string,
  center: string,
  amount: number,
  color: string
): void {
  this.chartTooltip = {
    visible: true,
    x: event.clientX + 15,
    y: event.clientY - 50,
    month,
    center,
    amount,
    color
  };
}

hideChartTooltip(): void {
  this.chartTooltip.visible = false;
}

paymentTotal(moyen: string): number {
  return this.filteredRecettes
    .filter((r: any) => r.moyen === moyen && this.isCountable(r))
    .reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0);
}
totalByCenterStatus(center: string, statut: string): number {
  return this.filteredRecettes
    .filter((r: any) =>
      r.region === center && this.isCountable(r) &&
      String(r.statut || '').trim() === statut
    )
    .reduce((sum: number, r: any) => sum + this.toNumber(r.amount), 0);
}
paymentDonutGradient(): string {
  const items = [
    { name: 'Espèces', color: '#1A8FA0' },
    { name: 'Virement', color: '#7C3AED' },
    { name: 'Carte', color: '#0284C7' },
    { name: 'Chèque', color: '#D97706' }
  ];

  const total = items.reduce((sum, item) => sum + this.paymentTotal(item.name), 0);

  if (total <= 0) {
    return 'conic-gradient(#E5E7EB 0 100%)';
  }

  let start = 0;

  const parts = items
    .filter(item => this.paymentTotal(item.name) > 0)
    .map(item => {
      const value = this.paymentTotal(item.name);
      const end = start + (value / total) * 100;
      const part = `${item.color} ${start}% ${end}%`;
      start = end;
      return part;
    });

  return `conic-gradient(${parts.join(', ')})`;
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
}
