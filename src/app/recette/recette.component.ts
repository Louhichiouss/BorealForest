import { Chart, registerables } from 'chart.js';
import { Component, OnDestroy, OnInit, NgZone } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { FormBuilder, Validators } from '@angular/forms';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';
import { financePeriodRange } from '../shared/finance-period-range';

type PeriodFilter = 'today' | 'month' | 'year' | 'all' | 'custom';

Chart.register(...registerables);
@Component({
  selector: 'app-recette',
  templateUrl: './recette.component.html',
  styleUrls: ['./recette.component.css']
})
export class RecetteComponent implements OnInit, OnDestroy {

  private revenueCenterChart: any;
  private revenuePaymentChart: any;
  private financeChartTimer: any;

  get financeChartYears(): number[] {
    const year = new Date().getFullYear();
    return Array.from({length: Math.max(1, year - 2023 + 1)}, (_, i) => year - i);
  }

  revenuePaymentTotal(): number {
    return this.filteredRecettes
      .filter(r => this.isCountable(r) && r.amountAvailable)
      .reduce((sum,r) => sum + this.toNumber(r.amount), 0);
  }

  revenuePaymentItems() {
    const colors: Record<string,string> = {
      'Especes': '#1A8FA0',
      'Virement': '#7C3AED',
      'Carte': '#0284C7',
      'Cheque': '#D97706'
    };

    const groups = new Map<string,number>();

    if (!this.recettesAvailable || !this.recetteAmountsAvailable) return [];

    for (const r of this.filteredRecettes) {
      if (!this.isCountable(r) || !r.amountAvailable) continue;

      const name = String(r.moyen || 'Non renseigne').trim() || 'Non renseigne';
      groups.set(name,(groups.get(name) || 0) + this.toNumber(r.amount));
    }

    const total = this.revenuePaymentTotal();

    return Array.from(groups.entries())
      .filter(([name, amount]) => amount > 0)
      .map(([name, amount]) => ({
        name,
        amount,
        color: colors[name.normalize('NFD').replace(/[\u0300-\u036f]/g,'')] || '#64748B',
        percent: total > 0 ? amount / total * 100 : 0
      }))
      .sort((a,b) => b.amount - a.amount);
  }

  scheduleFinanceCharts(): void {
    if (typeof document === 'undefined') return;

    clearTimeout(this.financeChartTimer);

    this.financeChartTimer = setTimeout(() => {
      this.ngZone.runOutsideAngular(() => this.renderFinanceCharts());
    }, 80);
  }

  renderFinanceCharts(): void {
    const center = document.getElementById('revenueCenterChart') as HTMLCanvasElement;
    const payment = document.getElementById('revenuePaymentChart') as HTMLCanvasElement;

    this.revenueCenterChart?.destroy();
    this.revenuePaymentChart?.destroy();

    const available = this.recettesAvailable && this.recetteAmountsAvailable;

    if (center) {
      const colors = ['#7C3AED','#0284C7','#D97706'];

      this.revenueCenterChart = new Chart(center,{
        type: 'bar',
        data: {
          labels: this.months,
          datasets: this.centres.map((c,i) => ({
            label: c,
            data: this.months.map((m,j) =>
              available ? this.monthlyCenterTotal(c,j) : null
            ),
            backgroundColor: colors[i],
            borderRadius: 6,
            maxBarThickness: 20
          }))
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#0A2342',
              padding: 12,
              cornerRadius: 10,
              callbacks: {
                label: (ctx: any) =>
                  ctx.dataset.label + ': ' + this.formatMoney(ctx.raw) + ' DT'
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: '#64748b', font: { size: 11 } }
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

    if (payment) {
      const items = this.revenuePaymentItems();

      this.revenuePaymentChart = new Chart(payment,{
        type: 'doughnut',
        data: {
          labels: items.map(t => t.name),
          datasets: [{
            data: items.map(t => t.amount),
            backgroundColor: items.map(t => t.color),
            borderColor: '#ffffff',
            borderWidth: 3,
            hoverOffset: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '76%',
          layout: { padding: 10 },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#0A2342',
              padding: 12,
              cornerRadius: 10,
              callbacks: {
                label: (ctx: any) =>
                  ctx.label + ': ' + this.formatMoney(ctx.raw) + ' DT'
              }
            }
          }
        }
      });
    }
  }

  financeLedgerAvailable = false;
  financeLedgerWriteEnabled = false;
  financeLegacyWriteEnabled = false;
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
  private paymentTotalsByCentre: Record<string, any | null> = {};
  filteredRecettes: any[] = [];

logo = '';
photo = '';
  searchText = '';
  centerFilter = '';
  paymentFilter = '';
  statusFilter: 'active' | 'cancelled' | 'all' = 'active';
  readonly centres = ['Tunis', 'Sousse', 'Sfax'];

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
    region: ['', Validators.required],
    moyen: ['Espèces'],
    notes: [''],
    payment_status: ['pending', Validators.required]
  });

  constructor(
    private appcomponent: AppComponent,
    private service: ServiceService,
    private fb: FormBuilder,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService,
    private popup: AdminPopupService, private ngZone: NgZone
  ) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  private financeRefreshSubscription?: Subscription;

  onApiAuthenticated(): void { this.apiAuthenticated = true; this.loadMutationCapabilities(); this.loadRecettes(); this.loadDepenses(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.financeLedgerAvailable = false; this.financeLedgerWriteEnabled = false; this.financeLegacyWriteEnabled = false; this.financeLedgerConfirmEnabled = false; this.financeLedgerLoading = false; this.financeLedgerSaving = false; this.recettesAvailable = false; this.depensesAvailable = false; this.recetteStatusAvailable = false; this.depenseStatusAvailable = false; this.recetteAmountsAvailable = false; this.depenseAmountsAvailable = false; this.recettes = []; this.depenses = []; this.filteredRecettes = []; this.showFormModal = false; this.showDetailsModal = false; }

  ngOnInit(): void {
  this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => { this.centerFilter = center; this.applyFilters(); });
  this.authSubscription = this.authState.user$.subscribe(user => {
    if (user) { this.apiAuthenticated = true; this.loadAdmin(); this.loadMutationCapabilities(); this.loadRecettes(); this.loadDepenses(); }
    else this.onApiLoggedOut();
  });
  this.financeRefreshSubscription = this.service.financeRefresh$.subscribe(() => { if (this.apiAuthenticated) { this.loadRecettes(); this.loadDepenses(); } });

  this.selectedPeriod = 'month';
  }

  ngOnDestroy(): void {
    clearTimeout(this.financeChartTimer);
    this.revenueCenterChart?.destroy();
    this.revenuePaymentChart?.destroy(); this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); this.financeRefreshSubscription?.unsubscribe(); }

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
      this.recetteStatusAvailable = Array.isArray(result?.columns) && (result.columns.includes('payment_status') || result.columns.includes('statut') || result.columns.includes('status'));
      this.recettesUnavailableMessage = this.recettesAvailable ? '' : String(result?.message || 'Données historiques indisponibles.');
      this.recettes = rows
        .map((r: any) => this.normalizeRecette(r))
        .sort((a: any, b: any) => {
          return String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id || 0) - Number(a.id || 0);
        });

      this.loadPaymentTotals();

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
        this.financeLegacyWriteEnabled = response?.success === 1 && response?.capabilities?.financeLegacy === true;
        this.financeLedgerConfirmEnabled = response?.success === 1 && response?.capabilities?.financeLedgerConfirm === true;
      },
      error: () => { this.financeLedgerWriteEnabled = false; this.financeLegacyWriteEnabled = false; this.financeLedgerConfirmEnabled = false; }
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

  private financeStatus(row: any): 'confirmed' | 'pending' | 'reversed' | 'unknown' {
    if (row?.source === 'ledger') return ['confirmed', 'pending', 'reversed'].includes(String(row.ledgerStatus)) ? row.ledgerStatus : 'unknown';
    if (row?.legacyStatus === 'reversed') return 'reversed';
    const explicit = String(row?.payment_status || '').trim().toLowerCase();
    if (explicit === 'confirmed' || explicit === 'pending' || explicit === 'cancelled') return explicit === 'cancelled' ? 'reversed' : explicit;
    const status = String(row?.statut || row?.status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (['annule', 'annulee', 'reversed', 'cancelled', 'canceled'].includes(status)) return 'reversed';
    if (['recu', 'paye', 'payee', 'paid', 'confirmed', 'encaisse', 'encaissee'].includes(status)) return 'confirmed';
    if (['en attente', 'impaye', 'impayee', 'pending', 'unpaid'].includes(status)) return 'pending';
    return 'unknown';
  }
  private isCountable(row: any): boolean { return this.financeStatus(row) !== 'reversed'; }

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
      notes: r.notes || '—',
      source: r.source || 'legacy',
      legacyStatus: r.legacy_status || 'active',
      payment_status: this.normalizeLegacyPaymentStatus(r.payment_status || r.statut || r.status),
      statut: r.legacy_status === 'reversed' ? 'Annulée' : this.paymentStatusLabel(this.normalizeLegacyPaymentStatus(r.payment_status || r.statut || r.status))
    };
  }

  private normalizeLegacyPaymentStatus(value: any): 'confirmed' | 'pending' | 'cancelled' | 'unknown' {
    const status = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (['recu','paye','payee','paid','confirmed','encaisse','encaissee'].includes(status)) return 'confirmed';
    if (['en attente','impaye','impayee','pending','unpaid'].includes(status)) return 'pending';
    if (['annule','annulee','reversed','cancelled','canceled'].includes(status)) return 'cancelled';
    return 'unknown';
  }
  private paymentStatusLabel(status: string): string {
    return ({ confirmed: 'Encaissé', pending: 'En attente', cancelled: 'Annulé', unknown: 'Statut inconnu' } as Record<string,string>)[status] || 'Statut inconnu';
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
      type: d.type_depense || d.type || 'Non renseigné',
      source: d.source || 'legacy',
      legacyStatus: d.legacy_status || 'active',
      statut: d.legacy_status === 'reversed' ? 'Annulée' : (d.statut || d.status || 'Historique')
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
    return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(this.toNumber(value));
  }

  formatAvailableMoney(value: any, available: boolean): string { return available ? `${this.formatMoney(value)} DT` : 'Indisponible'; }
  formatAvailableStatusMoney(value: any, available: boolean): string { return !this.recettesAvailable ? 'Indisponible' : available ? this.formatAvailableMoney(value, true) : 'Non renseigné'; }

  setPeriod(period: PeriodFilter): void {
    this.selectedPeriod = period;
    if (period !== 'custom') {
      this.showCustomDates = false;
    }
    this.applyFilters();
    this.loadPaymentTotals();
  }

  toggleCustomFilter(): void {
    if (this.selectedPeriod === 'custom' && this.showCustomDates) {
      this.showCustomDates = false;
      return;
    }

    this.selectedPeriod = 'custom';
    this.showCustomDates = true;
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
      const matchStatus = this.statusFilter === 'all' || (this.statusFilter === 'cancelled'
        ? this.financeStatus(r) === 'reversed' : this.financeStatus(r) !== 'reversed');

      return matchSearch && matchCenter && matchPayment && matchPeriod && matchStatus;
    });
    this.scheduleFinanceCharts();
  }

  resetFilters(): void {
    this.searchText = '';
    this.centerFilter = '';
    this.paymentFilter = '';
    this.statusFilter = 'active';
    this.selectedPeriod = 'all';
    this.showCustomDates = false;
    this.customStart = '';
    this.customEnd = '';
    this.applyFilters();
  }

  openAddModal(): void {
    if (!this.apiAuthenticated || !this.financeLedgerWriteEnabled || !this.financeLedgerAvailable) return;
    this.recetteForm.get('region')?.enable();
    this.isEditMode = false;
    this.selectedRecette = null;
    const today = new Date().toISOString().split('T')[0];

    this.recetteForm.reset({
      id: null,
      recette: '',
      date: today,
      region: this.centerFilter || 'Tunis',
      moyen: 'Espèces',
      notes: '',
      payment_status: 'pending'
    });

    this.showFormModal = true;
  }

  openEditModal(recette: any): void {
    if (!this.canEditFinanceOperation(recette)) return;
    this.isEditMode = true; this.selectedRecette = recette; this.recetteForm.get('region')?.enable();
    this.recetteForm.patchValue({ id: recette.id, recette: recette.amount, date: String(recette.date || '').slice(0, 10), region: recette.region, moyen: recette.moyen, notes: recette.notes || recette.description || '', payment_status: recette.payment_status || this.normalizeLegacyPaymentStatus(recette.statut || recette.status) });

    this.showFormModal = true;
  }

  canEditFinanceOperation(row: any): boolean {
    if (!this.apiAuthenticated || this.financeLedgerSaving) return false;
    if (row?.source === 'ledger') return ['pending','confirmed'].includes(String(row.ledgerStatus)) && this.financeLedgerWriteEnabled;
    return row?.source === 'legacy' && row.legacyStatus !== 'reversed' && this.financeLegacyWriteEnabled;
  }

  canReverseFinanceOperation(row: any): boolean {
    if (!this.apiAuthenticated || this.financeLedgerSaving) return false;
    if (row?.source === 'ledger') return ['pending', 'confirmed'].includes(String(row.ledgerStatus)) && this.financeLedgerWriteEnabled;
    return row?.source === 'legacy' && row.legacyStatus !== 'reversed' && this.financeLegacyWriteEnabled;
  }

  financeActionTitle(row: any, action: 'edit' | 'reverse'): string {
    if (row?.source === 'legacy' && !this.financeLegacyWriteEnabled) return 'Modification historique désactivée par mutation_capabilities.php.';
    if (row?.source === 'ledger' && !this.financeLedgerWriteEnabled) return 'Action désactivée par mutation_capabilities.php.';
    if (row?.legacyStatus === 'reversed' || row?.ledgerStatus === 'reversed') return 'Cette opération est déjà annulée.';
    return action === 'edit' ? 'Modifier avec journalisation financière' : 'Supprimer avec conservation de la trace financière';
  }

  openDetailsModal(recette: any): void {
  this.selectedRecette = recette;
  this.showDetailsModal = true;
}





  closeFormModal(): void {
    this.showFormModal = false;
    this.isEditMode = false;
    this.selectedRecette = null;
    this.recetteForm.get('region')?.enable();
    this.recetteForm.reset({ id: null, recette: '', date: '', region: this.centerFilter || 'Tunis', moyen: 'Espèces', notes: '', payment_status: 'pending' });
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
  }

  async saveRecette(): Promise<void> {
    if (!this.apiAuthenticated || this.financeLedgerSaving) return;
    
    // BOREAL_FINANCE_FORM_SNAPSHOT
    const value = this.recetteForm.getRawValue();
    const selectedSnapshot = this.selectedRecette
        ? { ...this.selectedRecette }
        : null;

    const normalizedAmount = String(value.recette ?? '')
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

    const editing = this.isEditMode;
    const legacyEdit = editing && selectedSnapshot?.source === 'legacy';
    const ledgerEdit = editing && selectedSnapshot?.source === 'ledger';
    if (editing && !this.canEditFinanceOperation(selectedSnapshot)) return;
    if (!editing && (!this.financeLedgerWriteEnabled || !this.financeLedgerAvailable)) return;
    if (this.recetteForm.invalid) { this.popup.notify('Veuillez remplir les champs obligatoires.', 'error', 'Champs obligatoires'); return; }
    this.financeLedgerSaving = true;
    if (!await this.popup.confirm(editing ? 'Enregistrer la modification financière ?' : 'Ajouter cette recette au registre audité ?', editing ? 'Confirmer la modification' : 'Confirmer la recette', editing ? 'Enregistrer' : 'Ajouter')) { this.financeLedgerSaving = false; return; }
     const requestId=this.requestId();
    const payload={amount:normalizedAmount,date:value.date,centre:value.region,payment_method:value.moyen,category:'Recette centre',description:value.notes||'',reference:''};
    const paymentStatus=String(value.payment_status || 'unknown');
    this.financeLedgerSaving=true;
    const legacyValues: Record<string, unknown> = {amount:normalizedAmount,date:value.date,centre:value.region,payment_method:value.moyen,description:value.notes||''};
    const previousPaymentStatus=String(selectedSnapshot?.payment_status||this.normalizeLegacyPaymentStatus(selectedSnapshot?.statut||selectedSnapshot?.status));
    if(legacyEdit&&paymentStatus!==previousPaymentStatus&&['confirmed','pending'].includes(paymentStatus))legacyValues['payment_status']=paymentStatus;
    const request=legacyEdit
      ? this.service.updateFinanceLegacyEntry('receipt',Number(selectedSnapshot?.id),legacyValues,requestId)
      : ledgerEdit
        ? this.service.updateFinanceLedgerEntry(Number(selectedSnapshot?.ledgerId),payload,requestId)
        : this.service.createFinanceLedgerEntry({...payload,entry_type:'receipt',request_id:requestId});
    request.subscribe({
      next:(response:any)=>{if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'La recette n’a pas été enregistrée.','error');return;}
        const ledgerId=Number(response.id || (ledgerEdit ? selectedSnapshot?.ledgerId : 0));
        const transition = !legacyEdit && ledgerId > 0 && paymentStatus === 'confirmed' && this.financeLedgerConfirmEnabled && (!ledgerEdit || selectedSnapshot?.ledgerStatus === 'pending')
          ? this.service.confirmFinanceLedgerEntry(ledgerId,this.requestId())
          : !legacyEdit && ledgerId > 0 && paymentStatus === 'cancelled' && (!ledgerEdit || selectedSnapshot?.ledgerStatus === 'pending')
            ? this.service.reverseFinanceLedgerEntry(ledgerId,this.requestId()) : null;
        if (transition) { transition.subscribe({next:(result:any)=>{this.financeLedgerSaving=false;this.service.notifyFinanceChanged();if(result?.success!==1){this.popup.notify('Recette enregistrée en attente, mais le statut demandé n’a pas été modifié.','error');this.closeFormModal();return;}this.popup.notify('Recette enregistrée avec statut audité.','success');this.closeFormModal();},error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'Recette enregistrée en attente, mais le statut demandé n’a pas pu être modifié.','error');this.service.notifyFinanceChanged();this.closeFormModal();}});return;}
        this.popup.notify(editing?'Recette modifiée avec trace d’audit.':'Recette enregistrée en attente de confirmation.','success');this.closeFormModal();this.service.notifyFinanceChanged();},
      error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'La recette n’a pas pu être enregistrée.','error');},
      complete:()=>{this.financeLedgerSaving=false;}
    });
  }

  async deleteRecette(recette: any): Promise<void> {
    if (!this.canDeleteFinanceOperation(recette) || this.financeLedgerSaving) return;
    this.financeLedgerSaving = true;
    if (!await this.popup.confirm('Retirer cette opération de la liste active ? La ligne source sera conservée et l’action tracée.','Supprimer de la liste active','Supprimer')) { this.financeLedgerSaving = false; return; }
    const requestId=this.requestId();
    const request=recette.source==='legacy'?this.service.reverseFinanceLegacyEntry('receipt',Number(recette.id),requestId):this.service.reverseFinanceLedgerEntry(Number(recette.ledgerId),requestId);
    request.subscribe({next:(response:any)=>{if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'Le retrait a échoué.','error');return;}this.popup.notify('Opération retirée de la liste active avec trace d’audit.','success');this.statusFilter='active';this.service.notifyFinanceChanged();},error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'Le retrait de la recette a échoué.','error');},complete:()=>{this.financeLedgerSaving=false;}});
  }

  async cancelRecette(recette: any): Promise<void> {
    if (!this.canCancelFinanceOperation(recette) || this.financeLedgerSaving) return;
    this.financeLedgerSaving = true;
    if (!await this.popup.confirm('Annuler cette opération active ? La trace financière sera conservée. Aucun motif n’est requis.','Annuler la recette','Confirmer l’annulation')) { this.financeLedgerSaving = false; return; }
    const requestId=this.requestId();
    const request=recette.source==='legacy'?this.service.reverseFinanceLegacyEntry('receipt',Number(recette.id),requestId):this.service.reverseFinanceLedgerEntry(Number(recette.ledgerId),requestId);
    request.subscribe({next:(response:any)=>{if(response?.success!==1){this.financeLedgerSaving=false;this.popup.notify(response?.message||'L’annulation a échoué.','error');return;}this.popup.notify('Recette annulée avec trace d’audit.','success');this.statusFilter='active';this.service.notifyFinanceChanged();},error:(error:any)=>{this.financeLedgerSaving=false;this.popup.notify(error?.error?.message||'L’annulation de la recette a échoué.','error');},complete:()=>{this.financeLedgerSaving=false;}});
  }
  async confirmRecette(recette: any): Promise<void> {
    if (recette?.source !== 'ledger' || recette.ledgerStatus !== 'pending' || !this.financeLedgerConfirmEnabled || this.financeLedgerSaving) return;
    this.financeLedgerSaving = true;
    if (!await this.popup.confirm('Confirmer cette recette en attente ?', 'Confirmer la recette', 'Confirmer')) { this.financeLedgerSaving = false; return; }
    this.service.confirmFinanceLedgerEntry(Number(recette.ledgerId), this.requestId()).subscribe({
      next: (response: any) => { if (response?.success !== 1) { this.financeLedgerSaving=false; this.popup.notify(response?.message || 'La confirmation a echoue.', 'error'); return; } this.popup.notify('Recette confirmee.', 'success'); this.service.notifyFinanceChanged(); },
      error: (error: any) => { this.financeLedgerSaving = false; this.popup.notify(error?.error?.message || 'La confirmation de cette recette a echoue.', 'error'); },
      complete: () => { this.financeLedgerSaving = false; }
    });
  }  getFrenchDay(dateValue: string): string {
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

  private loadPaymentTotals(): void {
    if (!this.apiAuthenticated) return;
    if (this.selectedPeriod === 'custom' && (!this.customStart || !this.customEnd || this.customStart > this.customEnd)) {
      for (const centre of this.centres) this.paymentTotalsByCentre[centre] = null;
      return;
    }
    const range = financePeriodRange(this.selectedPeriod, this.customStart, this.customEnd);
    for (const centre of this.centres) {
      this.paymentTotalsByCentre[centre] = null;
      this.service.getrecette(centre, range.from, range.to).subscribe({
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
