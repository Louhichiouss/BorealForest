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
type PeriodFilter = 'today' | 'month' | 'year' | 'all' | 'custom';
Chart.register(...registerables);
@Component({
  selector: 'app-depense',
  templateUrl: './depense.component.html',
  styleUrls: ['./depense.component.css']
})
export class DepenseComponent implements OnInit, OnDestroy {
  readonly historicalFinanceReadOnly = true;
  financeLedgerAvailable = false;
  financeLedgerWriteEnabled = false;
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
  filteredDepenses: any[] = [];
typeChart: any;
  logo = '';
photo = '';

  searchText = '';
  centerFilter = '';
  typeFilter = '';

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
    jour: ['', Validators.required],
    region: ['', Validators.required],
    type: ['Autre'],
    statut: ['Payé'],
    scan: [''],
    fournisseur: [''],
    numero_facture: ['']
  });

constructor(
  private appcomponent: AppComponent,
  private service: ServiceService,
  private fb: FormBuilder,
  private router: Router,
  private centerContext: AdminCenterContextService,
  private authState: AuthSessionStateService
) {}
  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  onApiAuthenticated(): void { this.loadDepenses(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.financeLedgerAvailable = false; this.financeLedgerWriteEnabled = false; this.financeLedgerConfirmEnabled = false; this.financeAttachmentsEnabled = false; this.financeLedgerLoading = false; this.financeLedgerSaving = false; this.depensesAvailable = false; this.depenseStatusAvailable = false; this.depenseAmountsAvailable = false; this.depenses = []; this.filteredDepenses = []; this.showFormModal = false; this.showDetailsModal = false; }
  ngOnInit(): void {
  this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => { this.centerFilter = center; this.applyFilters(); });
  this.authSubscription = this.authState.user$.subscribe(user => {
    if (user) { this.apiAuthenticated = true; this.loadAdmin(); this.loadMutationCapabilities(); this.loadDepenses(); }
    else this.onApiLoggedOut();
  });

  this.selectedPeriod = 'month';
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
      this.financeLedgerConfirmEnabled = response?.success === 1 && response?.capabilities?.financeLedgerConfirm === true;
      this.financeAttachmentsEnabled = response?.success === 1 && response?.capabilities?.financeAttachments === true;
    },
    error: () => { this.financeLedgerWriteEnabled = false; this.financeLedgerConfirmEnabled = false; this.financeAttachmentsEnabled = false; }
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

private isCountable(row: any): boolean { return row?.source !== 'ledger' || row?.ledgerStatus === 'confirmed'; }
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
      statut: d.statut || 'Non renseigné',
      scan: d.fichier || '—'
    };
  }

  onDepenseFileSelected(event: any): void {
    const file = event.target.files[0];
    if (file) this.selectedDepenseFile = file;
  }

  saveDepense(): void {
    if (!this.apiAuthenticated || !this.financeLedgerWriteEnabled || !this.financeLedgerAvailable || this.financeLedgerSaving) return;
    if (this.depenseForm.invalid) { alert('Veuillez remplir tous les champs obligatoires.'); return; }
    if (this.selectedDepenseFile && !this.financeAttachmentsEnabled) { alert('Le registre des justificatifs n’est pas disponible.'); return; }
    const value = this.depenseForm.getRawValue();
    const payload: any = { amount: value.depense, date: value.date, centre: value.region, category: value.type, payment_method: 'Non renseigné', reference: value.numero_facture || value.fournisseur || '', description: value.description || '' };
    this.financeLedgerSaving = true;
    const reqId = this.requestId();
    const request = this.isEditMode && this.selectedDepense?.source === 'ledger'
      ? this.service.updateFinanceLedgerEntry(Number(this.selectedDepense.ledgerId), payload, reqId)
      : this.service.createFinanceLedgerEntry({ ...payload, entry_type: 'expense', request_id: reqId });
    request.subscribe({
      next: (response: any) => {
        if (response?.success !== 1) { alert('Dépense non enregistrée.'); return; }
        const ledgerId = Number(response.id || (this.isEditMode ? this.selectedDepense?.ledgerId : 0));
        if (this.selectedDepenseFile && ledgerId > 0) {
          this.service.uploadDepenseFile(ledgerId, this.selectedDepenseFile).subscribe({
            next: (upload: any) => { if (upload?.success !== 1) { alert('Écriture enregistrée, mais le justificatif n’a pas été confirmé.'); return; } this.financeLedgerSaving = false; alert('Dépense et justificatif enregistrés.'); this.closeFormModal(); this.loadFinanceLedger(); },
            error: () => { this.financeLedgerSaving = false; alert('Écriture enregistrée, mais le justificatif a échoué.'); this.loadFinanceLedger(); }
          });
          return;
        }
        this.financeLedgerSaving = false; alert(this.isEditMode ? 'Écriture modifiée.' : 'Dépense en attente de confirmation.'); this.closeFormModal(); this.loadFinanceLedger();
      },
      error: () => { this.financeLedgerSaving = false; alert('Échec de l’enregistrement de la dépense.'); }
    });
  }

  openAddModal(): void {
    this.isEditMode = false;
    this.selectedDepense = null;
    this.selectedDepenseFile = null;

    const today = new Date().toISOString().split('T')[0];

    this.depenseForm.reset({
      id: null,
      depense: '',
      description: '',
      date: today,
      jour: this.getFrenchDay(today),
      region: 'Tunis',
      type: 'Autre',
      statut: 'Payé',
      scan: '',
      fournisseur: '',
      numero_facture: ''
    });

    this.showFormModal = true;
  }

  openEditModal(depense: any): void {
    if (depense?.source !== 'ledger' || depense?.ledgerStatus !== 'pending' || !this.financeLedgerWriteEnabled) return;
    this.isEditMode = true;
    this.selectedDepense = depense;
    this.selectedDepenseFile = null;
    this.depenseForm.patchValue({ id: depense.id, depense: depense.amount, description: depense.description, date: depense.date, jour: depense.jour, region: depense.region, type: depense.type, statut: depense.statut, scan: '', fournisseur: depense.fournisseur, numero_facture: depense.num });
    this.showFormModal = true;
  }

  deleteDepense(depense: any): void {
    if (depense?.source !== 'ledger' || !this.financeLedgerWriteEnabled || !confirm('Corriger cette ecriture par annulation ?')) return;
    this.financeLedgerSaving = true;
    this.service.reverseFinanceLedgerEntry(Number(depense.ledgerId), this.requestId()).subscribe({
      next: (response: any) => { if (response?.success !== 1) { alert('Echec de la correction.'); return; } this.loadFinanceLedger(); },
      error: () => { this.financeLedgerSaving = false; alert('Echec de la correction de cette ecriture.'); },
      complete: () => { this.financeLedgerSaving = false; }
    });
  }

  confirmDepense(depense: any): void {
    if (depense?.source !== 'ledger' || depense.ledgerStatus !== 'pending' || !this.financeLedgerConfirmEnabled) return;
    this.financeLedgerSaving = true;
    this.service.confirmFinanceLedgerEntry(Number(depense.ledgerId), this.requestId()).subscribe({
      next: (response: any) => { if (response?.success !== 1) { alert('Echec de la confirmation.'); return; } this.loadFinanceLedger(); },
      error: () => { this.financeLedgerSaving = false; alert('Echec de la confirmation de cette depense.'); },
      complete: () => { this.financeLedgerSaving = false; }
    });
  }
  downloadScan(dep: any): void {
    if (dep?.source === 'ledger' && dep?.attachmentId) { this.service.downloadFinanceAttachment(Number(dep.attachmentId)).subscribe({ next: blob => { const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url; link.download=String(dep.scan || 'justificatif'); link.click(); URL.revokeObjectURL(url); }, error: () => alert('Téléchargement du justificatif impossible.') }); return; }
    if (dep?.source !== 'ledger') return;
    if (!dep.scan || dep.scan === '—') return;
    const filename = String(dep.scan).split('/').pop();
    if (!filename) return;
    window.open(this.service.baseUrl + 'api/downloadDepenseFile.php?file=' + encodeURIComponent(filename), '_blank', 'noopener');
  }

  openDetailsModal(depense: any): void {
    this.selectedDepense = depense;
    this.showDetailsModal = true;
  }

  closeFormModal(): void {
    this.showFormModal = false;
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
  }

  onDateChange(): void {
    const date = this.depenseForm.value.date;
    if (date) this.depenseForm.patchValue({ jour: this.getFrenchDay(date) });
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
        this.isInPeriod(d.date);
    });

 setTimeout(() => {
      this.renderTypeChart();
  },50);

  }

  setPeriod(period: PeriodFilter): void {
    this.selectedPeriod = period;
    if (period !== 'custom') this.showCustomDates = false;
    this.applyFilters();
  }

  toggleCustomFilter(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = !this.showCustomDates;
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
    return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(this.toNumber(value));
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
  const s = String(statut || 'Payé').toLowerCase();

  if (s === 'impayé' || s === 'impaye' || s === 'unpaid') {
    return 'status-unpaid';
  }

  if (s === 'partial' || s === 'partiel' || s === 'partiellement payé') {
    return 'status-partial';
  }

  return 'status-paid';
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


renderTypeChart(): void {
  const canvas: any = document.getElementById('expenseTypeChart');
  if (!canvas) return;

  const labels = this.expenseTypes.map(t => t.name);
  const data = this.expenseTypes.map(t => this.totalByType(t.name));
  const colors = this.expenseTypes.map(t => t.color);

  if (this.typeChart) {
    this.typeChart.destroy();
  }

  this.typeChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderWidth: 3,
        borderColor: '#ffffff',
        hoverOffset: 10
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '58%',
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            label: (context: any) => {
              const value = context.raw || 0;
              return `${context.label}: ${this.formatMoney(value)} DT`;
            }
          }
        }
      }
    }
  });
}

ngOnDestroy(): void {

  if (this.typeChart) {
    this.typeChart.destroy();
    this.typeChart = null;
  }

  this.chartTooltip.visible = false;

  this.showFormModal = false;
  this.showDetailsModal = false;
  this.centerSubscription?.unsubscribe();
  this.authSubscription?.unsubscribe();
}

onCenterFilterChange(value: string): void { this.centerFilter = this.centerContext.setSelectedCentre(value); this.applyFilters(); }
}

