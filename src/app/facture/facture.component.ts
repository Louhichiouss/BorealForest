import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription, finalize } from 'rxjs';
import { AppComponent } from '../app.component';
import { FormBuilder, Validators } from '@angular/forms';
import { ServiceService } from '../model/service.service';
import { DatePeriod, filterFinanceRows } from '../shared/date-period';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';

type InvoiceStatus = 'Paid' | 'Unpaid' | 'Partial';

interface PatientInvoice {
  id: number;
  invoiceNumber: string;
  patientId: number;
  patientName: string;
  center: string;
  date: string;
  sessions: number | null;
  unitPriceTtc: number | null;
  storedTotal: number | null;
  amountPaid: number | null;
  balanceDue: number | null;
  paymentCount: number | null;
  paymentStatus: string;
  statusAvailable: boolean;
  status: InvoiceStatus | 'Indisponible';
}

@Component({
  selector: 'app-facture',
  templateUrl: './facture.component.html',
  styleUrls: ['./facture.component.css']
})
export class FactureComponent implements OnInit, OnDestroy {
  invoiceMutationsEnabled = false;
  invoicePaymentsEnabled = false;
  invoiceMutationNotice = '';
  apiAuthenticated = false;
  searchText = '';
  statusFilter = '';
  centerFilter = '';
  selectedPeriod: DatePeriod = 'all';
  customStart = '';
  customEnd = '';
  showCustomDates = false;
logo = '';
photo = '';
  showFormModal = false;
  showDetailsModal = false;
  showPaymentModal = false;
  paymentLoading = false;
  paymentSaving = false;
  paymentError = '';
  invoicePayments: any[] = [];
  paymentInvoice: PatientInvoice | null = null;
  isEditMode = false;

  selectedInvoice: PatientInvoice | null = null;

  invoices: PatientInvoice[] = [];
  invoicesLoading = false;
  invoicesLoadError = '';

  patientSearch = '';
  patientResults: any[] = [];
  selectedPatient: any = null;

  invoiceForm = this.fb.group({
    id: [null],
    invoiceNumber: [''],
    date: ['', Validators.required],
    patientId: [null, Validators.required],
    patientName: ['', Validators.required],
    center: ['', Validators.required],
    sessions: ['', Validators.required],
    unitPriceTtc: ['', Validators.required],
    status: ['Unpaid', Validators.required]
  });
  invoicePaymentForm = this.fb.group({
    amount: ['', [Validators.required, Validators.min(0.001)]],
    payment_method: [''],
    payment_reference: ['']
  });

  constructor(
    private appcomponent: AppComponent,
    private fb: FormBuilder,
    private service: ServiceService,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService,
    private popup: AdminPopupService
  ) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;

  ngOnInit(): void {
  this.authSubscription = this.authState.user$.subscribe(user => {
    if (user) { this.apiAuthenticated = true; this.loadAdmin(); this.loadInvoices(); this.loadInvoiceCapabilities(); }
    else this.onApiLoggedOut();
  });
  this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => { this.centerFilter = center; });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); }

  onApiAuthenticated(): void { this.loadInvoices(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.invoiceMutationsEnabled = false; this.invoicePaymentsEnabled = false; this.invoices = []; this.invoicePayments = []; this.showFormModal = false; this.showDetailsModal = false; this.showPaymentModal = false; }

  private loadInvoiceCapabilities(): void {
    this.service.getMutationCapabilities().subscribe({
      next: (result: any) => { this.invoicePaymentsEnabled = Number(result?.success) === 1 && result?.capabilities?.invoicePayments === true; this.invoiceMutationsEnabled = Number(result?.success) === 1 && result?.capabilities?.invoices === true; },
      error: () => { this.invoicePaymentsEnabled = false; this.invoiceMutationsEnabled = false; }
    });
  }

  onCenterFilterChange(value: string): void { this.centerFilter = this.centerContext.setSelectedCentre(value); }

  loadInvoices(): void {
    this.invoicesLoading = true;
    this.invoicesLoadError = '';
    this.service.getFacturePatient().subscribe({
      next: (res: any) => {
        const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : null;
        if (Number(res?.success) === 0 || !rows) {
          this.invoices = [];
          this.invoicesLoadError = 'La réponse de l’API factures est invalide.';
          this.invoicesLoading = false;
          return;
        }
        this.invoices = rows.map((f: any) => {
          const rawStatus = String(f.statut ?? f.status ?? '').trim().toLocaleLowerCase('fr');
          const status: InvoiceStatus | 'Indisponible' = ['paid', 'payé', 'reçu', 'recu'].includes(rawStatus)
            ? 'Paid'
            : ['unpaid', 'impayé', 'impaye'].includes(rawStatus)
              ? 'Unpaid'
              : ['partial', 'partiel', 'partiellement payé'].includes(rawStatus)
                ? 'Partial'
                : 'Indisponible';
          return {
            id: Number(f.id),
            invoiceNumber: `Facture${String(f.date_facture || '').slice(0, 4)}-${String(f.id).padStart(4, '0')}`,
            patientId: Number(f.patient_id),
            patientName: f.patient_nom || '—',
            center: f.centre || 'Non renseigné',
            date: f.date_facture || '',
            sessions: this.numberOrNull(f.nb_seances),
            unitPriceTtc: this.numberOrNull(f.prix_unitaire),
            storedTotal: this.numberOrNull(f.total),
            amountPaid: this.numberOrNull(f.amount_paid),
            balanceDue: this.numberOrNull(f.balance_due),
            paymentCount: f.payment_count === null || f.payment_count === undefined ? null : Number(f.payment_count),
            paymentStatus: String(f.payment_status || 'legacy'),
            statusAvailable: status !== 'Indisponible',
            status
          };
        });
        this.invoicesLoading = false;
      },
      error: (error: any) => {
        this.invoices = [];
        this.invoicesLoading = false;
        this.invoicesLoadError = error?.status === 0
          ? 'Impossible de joindre l’API factures locale. Les indicateurs ne sont pas calculés.'
          : `Le chargement des factures a échoué (HTTP ${error?.status || 'inconnu'}).`;
      }
    });
  }

  searchPatients(): void {
    const q = this.patientSearch.trim();

    if (q.length < 2) {
      this.patientResults = [];
      return;
    }

    this.service.searchPatient(q).subscribe((res: any) => {
      this.patientResults = res?.data || [];
    });
  }

  selectPatient(patient: any): void {
    this.selectedPatient = patient;
    this.patientSearch = `${patient.P_nom} ${patient.P_prenom}`;
    this.patientResults = [];

    this.invoiceForm.patchValue({
      patientId: patient.P_id,
      patientName: `${patient.P_nom} ${patient.P_prenom}`,
      center: patient.P_region
    });
  }

  get filteredInvoices(): PatientInvoice[] {
    return filterFinanceRows(this.invoices, {
      query: this.searchText,
      center: this.centerFilter,
      centerValue: invoice => invoice.center,
      status: this.statusFilter,
      statusValue: invoice => invoice.status,
      period: this.selectedPeriod,
      customStart: this.customStart,
      customEnd: this.customEnd,
      dateValue: invoice => invoice.date,
      searchValues: invoice => [invoice.invoiceNumber, invoice.patientName, invoice.center, invoice.date]
    });
  }

  setPeriod(period: DatePeriod): void {
    this.selectedPeriod = period;
    this.showCustomDates = period === 'custom';
  }

  applyCustomPeriod(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = true;
  }

  get kpiInvoices(): PatientInvoice[] {
    return filterFinanceRows(this.invoices, {
      center: this.centerFilter,
      centerValue: invoice => invoice.center,
      period: this.selectedPeriod,
      customStart: this.customStart,
      customEnd: this.customEnd,
      dateValue: invoice => invoice.date,
      searchValues: () => []
    });
  }

  openAddModal(): void {
    this.isEditMode = false;
    this.selectedInvoice = null;
    this.selectedPatient = null;
    this.patientSearch = '';
    this.patientResults = [];

    this.invoiceForm.reset({
      id: null,
      invoiceNumber: '',
      date: new Date().toISOString().split('T')[0],
      patientId: null,
      patientName: '',
      center: '',
      sessions: '',
      unitPriceTtc: '',
      status: 'Unpaid'
    });

    this.showFormModal = true;
  }

  openEditModal(invoice: PatientInvoice): void {
    this.isEditMode = true;
    this.selectedInvoice = invoice;
    this.patientSearch = invoice.patientName;
    this.patientResults = [];

    this.invoiceForm.patchValue({
      id: invoice.id as any,
      invoiceNumber: invoice.invoiceNumber,
      date: invoice.date,
      patientId: invoice.patientId as any,
      patientName: invoice.patientName,
      center: invoice.center,
      sessions: invoice.sessions as any,
      unitPriceTtc: invoice.unitPriceTtc as any,
      status: invoice.status
    });

    this.showFormModal = true;
  }

  saveInvoice(): void {
    if (!this.invoiceMutationsEnabled) {
      this.popup.notify('Les factures historiques sont consultables. Ajout, modification et suppression attendent l’autorisation des écritures et la politique de correction des factures.', "error", "Facturation");
      return;
    }
    if (this.invoiceForm.invalid) {
      this.popup.notify('Veuillez choisir un patient et remplir tous les champs.', 'error', 'Champs obligatoires');
      return;
    }

    const v: any = this.invoiceForm.value;
    const total = Number(v.sessions || 0) * Number(v.unitPriceTtc || 0);

    const payload: any = {
      id: v.id,
      patient_id: Number(v.patientId),
      patient_nom: v.patientName,
      centre: v.center,
      nb_seances: Number(v.sessions),
      prix_unitaire: Number(v.unitPriceTtc),
      total: total,
      statut: v.status,
      date_facture: v.date
    };

    const request = this.isEditMode
      ? this.service.updateFacturePatient(payload)
      : this.service.addFacturePatient(payload);

    request.subscribe({
      next: (result: any) => {
        if (Number(result?.success) !== 1) {
          this.popup.notify(result?.message || 'Le serveur n’a pas confirmé l’enregistrement de la facture.', "error", "Facturation");
          return;
        }
        this.popup.notify(this.isEditMode ? 'Facture modifiée avec succès.' : 'Facture ajoutée avec succès.', 'success');
        this.closeFormModal();
        this.loadInvoices();
      },
      error: (error: any) => this.popup.notify(error?.error?.message || `Enregistrement de la facture impossible (HTTP ${error?.status || 'inconnu'}).`, 'error')
    });
  }

  async deleteInvoice(invoice: PatientInvoice): Promise<void> {
    if (!this.invoiceMutationsEnabled) return;
    if (!await this.popup.confirm('Cette facture sera archivée et restera conservée dans son historique.', 'Archiver la facture ?', 'Archiver')) return;

    this.service.archiveFacturePatient(invoice.id).subscribe({
      next: (result: any) => {
        if (Number(result?.success) !== 1) { this.popup.notify(result?.message || 'Archivage non confirmé.', 'error', 'Facturation'); return; }
        this.popup.notify('Facture archivée avec succès.', 'success', 'Facturation');
        this.loadInvoices();
      },
      error: (error: any) => { this.popup.notify(error?.error?.message || `Archivage impossible (HTTP ${error?.status || 'réseau'}).`, 'error', 'Facturation'); }
    });
  }

  openDetailsModal(invoice: PatientInvoice): void {
    this.selectedInvoice = invoice;
    this.showDetailsModal = true;
  }

  openPaymentModal(invoice: PatientInvoice): void {
    if (!this.invoicePaymentsEnabled || !this.apiAuthenticated) return;
    this.paymentInvoice = invoice;
    this.invoicePayments = [];
    this.paymentError = '';
    this.paymentLoading = true;
    this.invoicePaymentForm.reset({ amount: '', payment_method: '', payment_reference: '' });
    this.showPaymentModal = true;
    this.service.getInvoicePayments(invoice.id).pipe(finalize(() => { this.paymentLoading = false; })).subscribe({
      next: (response: any) => {
        const row = Array.isArray(response?.data) ? response.data[0] : null;
        if (Number(response?.success) !== 1 || !row) {
          this.paymentError = response?.message || 'Les règlements de cette facture sont indisponibles.';
          return;
        }
        this.invoicePayments = Array.isArray(row.payments) ? row.payments : [];
      },
      error: (error: any) => { this.paymentError = `Chargement des règlements impossible (HTTP ${error?.status || 'inconnu'}).`; },
    });
  }

  saveInvoicePayment(): void {
    if (!this.invoicePaymentsEnabled || !this.paymentInvoice || this.invoicePaymentForm.invalid || this.paymentSaving) return;
    this.paymentSaving = true;
    this.paymentError = '';
    const value: any = this.invoicePaymentForm.value;
    this.service.recordInvoicePayment({
      action: 'record', invoice_id: this.paymentInvoice.id, amount: value.amount,
      payment_method: value.payment_method, payment_reference: value.payment_reference,
      request_id: this.newRequestId()
    }).pipe(finalize(() => { this.paymentSaving = false; })).subscribe({
      next: (response: any) => {
        if (Number(response?.success) !== 1) {
          this.paymentError = response?.message || 'Le serveur n’a pas confirmé le paiement.';
          return;
        }
        this.popup.notify('Règlement enregistré.', 'success', 'Facturation');
        this.closePaymentModal();
        this.loadInvoices();
      },
      error: (error: any) => { this.paymentError = error?.error?.message || `Enregistrement refusé (HTTP ${error?.status || 'inconnu'}).`; },
    });
  }

  async reverseInvoicePayment(payment: any): Promise<void> {
    if (!this.invoicePaymentsEnabled || payment?.status !== 'confirmed' || !await this.popup.confirm('Le règlement sera corrigé par une opération d’annulation auditée.', 'Corriger le règlement', 'Annuler le règlement')) return;
    this.paymentSaving = true;
    this.paymentError = '';
    this.service.reverseInvoicePayment(Number(payment.id), this.newRequestId()).pipe(finalize(() => { this.paymentSaving = false; })).subscribe({
      next: (response: any) => {
        if (Number(response?.success) !== 1) {
          this.paymentError = response?.message || 'La correction du règlement a échoué.';
          return;
        }
        this.popup.notify('Règlement corrigé par annulation auditée.', 'success', 'Facturation');
        if (this.paymentInvoice) this.openPaymentModal(this.paymentInvoice);
        this.loadInvoices();
      },
      error: (error: any) => { this.paymentError = error?.error?.message || `Correction refusée (HTTP ${error?.status || 'inconnu'}).`; },
    });
  }

  closePaymentModal(): void { this.showPaymentModal = false; this.paymentInvoice = null; this.invoicePayments = []; }

  private newRequestId(): string {
    return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 18)}`;
  }

  closeFormModal(): void {
    this.showFormModal = false;
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
  }

  htFromTtc(ttc: number | null): number | null {
    return ttc === null ? null : ttc / 1.19;
  }

  tvaFromTtc(ttc: number | null): number | null {
    const ht = this.htFromTtc(ttc);
    return ttc === null || ht === null ? null : ttc - ht;
  }

  totalTtc(invoice: PatientInvoice): number | null {
    if (invoice.storedTotal !== null) return invoice.storedTotal;
    return invoice.sessions !== null && invoice.unitPriceTtc !== null
      ? invoice.sessions * invoice.unitPriceTtc
      : null;
  }

  get invoiceCount(): number { return this.kpiInvoices.length; }

  get totalBilledTtc(): number | null {
    const amounts = this.kpiInvoices.map(invoice => this.totalTtc(invoice));
    return amounts.some(amount => amount === null)
      ? null
      : (amounts as number[]).reduce((sum, amount) => sum + amount, 0);
  }

  get totalCollectedTtc(): number | null {
    const amounts = this.kpiInvoices.map(invoice => invoice.amountPaid);
    return amounts.some(amount => amount === null) ? null : (amounts as number[]).reduce((sum, amount) => sum + amount, 0);
  }

  get totalBalanceDue(): number | null {
    const amounts = this.kpiInvoices.map(invoice => invoice.balanceDue);
    return amounts.some(amount => amount === null) ? null : (amounts as number[]).reduce((sum, amount) => sum + amount, 0);
  }

  get paidInvoiceCount(): number | null {
    return !this.invoicesLoadError && this.kpiInvoices.every(invoice => invoice.statusAvailable)
      ? this.kpiInvoices.filter(invoice => invoice.status === 'Paid').length
      : null;
  }

  get partialOrUnpaidInvoiceCount(): number | null {
    return !this.invoicesLoadError && this.kpiInvoices.every(invoice => invoice.statusAvailable)
      ? this.kpiInvoices.filter(invoice => invoice.status === 'Partial' || invoice.status === 'Unpaid').length
      : null;
  }

  totalHt(invoice: PatientInvoice): number | null {
    return this.htFromTtc(this.totalTtc(invoice));
  }

  totalTva(invoice: PatientInvoice): number | null {
    return this.tvaFromTtc(this.totalTtc(invoice));
  }

  unitPriceHt(invoice: PatientInvoice): number | null {
    return this.htFromTtc(invoice.unitPriceTtc);
  }

  formTotalTtc(): number | null {
    const sessions = this.numberOrNull(this.invoiceForm.value.sessions);
    const unitPrice = this.numberOrNull(this.invoiceForm.value.unitPriceTtc);
    return sessions !== null && unitPrice !== null ? sessions * unitPrice : null;
  }

  formTotalHt(): number | null {
    return this.htFromTtc(this.formTotalTtc());
  }

  formTotalTva(): number | null {
    return this.tvaFromTtc(this.formTotalTtc());
  }

  formatMoney(value: any): string {
    if (value === null || value === undefined || value === '') return 'Indisponible';
    const amount = Number(value);
    return Number.isFinite(amount)
      ? new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(amount)
      : 'Indisponible';
  }

  private numberOrNull(value: unknown): number | null {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const parsed = Number(String(value).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  }

  getPatientName(patientId: number): string {
    const inv = this.invoices.find(i => i.patientId === Number(patientId));
    return inv?.patientName || this.invoiceForm.value.patientName || '—';
  }

  getPatientPhone(patientId: number): string {
    return this.selectedPatient?.P_tel || 'Non renseigné';
  }

  getCenterAddress(center: string): string {
    if (center === 'Sfax') return 'Rue Ahmed Aloulou, Immeuble Ibn Sina, Tunisie';
    if (center === 'Sousse') return 'En face Clinique Le Yoser, Sousse';
    return '31 Alain Savary, en face club de tennis, au-dessus Banque Zitouna, Tunis';
  }

  formatHeaderDate(): string {
    return new Date().toLocaleDateString('fr-FR', {
      weekday: 'short',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  getCenterBadgeClass(center: string): string {
    return 'badge-' + String(center || 'tunis').toLowerCase();
  }

  getStatusClass(status: string): string {
    return 'status-' + String(status || '').toLowerCase();
  }

printInvoice(): void {
  const content = document.getElementById('invoice-print-area');
 
  if (!content) {
    this.popup.notify('La zone à imprimer est introuvable.', 'error', 'Impression impossible');
    return;
  }

  const oldFrame = document.getElementById('invoice-print-frame');
  if (oldFrame) oldFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'invoice-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';

  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;

  let html = content.outerHTML;

  html = html.replace(
    /src="assets\/img\/logo2\.jpg"/g,
    `src="${window.location.origin}/assets/img/logo2.jpg"`
  );

  doc.open();
  doc.write(`
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Facture</title>

<style>
${this.getInvoicePrintCss()}
</style>
</head>

<body>
${html}
</body>
</html>
`);
  doc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  }, 800);
}

getInvoicePrintCss(): string {
  return `
*{
  box-sizing:border-box !important;
}

@page{
  size:A4 portrait;
  margin:6mm;
}

html,body{
  margin:0 !important;
  padding:0 !important;
  background:#fff !important;
  font-family:'Segoe UI', Arial, sans-serif !important;
  color:#111 !important;
  -webkit-print-color-adjust:exact !important;
  print-color-adjust:exact !important;
}

.invoice-paper{
  width:190mm !important;
  min-height:270mm !important;
  padding:10mm 14mm !important;
  margin:0 auto !important;
  background:#fff !important;
  font-size:10px !important;
}

.invoice-header-model{
  display:flex !important;
  justify-content:space-between !important;
  align-items:flex-start !important;
}

.invoice-header-model h1{
  font-size:26px !important;
  color:#0A2A66 !important;
  margin:0 !important;
  font-weight:400 !important;
}

.invoice-logo-round{
  width:95px !important;
  height:70px !important;
  max-width:95px !important;
  max-height:70px !important;
  flex:0 0 95px !important;
  display:flex !important;
  align-items:center !important;
  justify-content:center !important;
  overflow:hidden !important;
  background:transparent !important;
  border-radius:0 !important;
}

.invoice-logo-round img{
  width:95px !important;
  height:70px !important;
  max-width:95px !important;
  max-height:70px !important;
  object-fit:contain !important;
  display:block !important;
}

.invoice-blue-line{
  height:2px !important;
  background:#2f6fd6 !important;
  margin:10px 0 18px !important;
}

.invoice-paper h3{
  font-size:26px !important;
  margin:0 0 12px !important;
  font-weight:400 !important;
}

.invoice-paper p{
  margin:4px 0 !important;
}

.invoice-info-box{
  display:grid !important;
  grid-template-columns:1.25fr 1fr !important;
  gap:55px !important;
  margin-top:28px !important;
  margin-bottom:32px !important;
}

.invoice-grey-box{
  background:#f1f1f1 !important;
  padding:12px !important;
}

.invoice-info-box h4{
  font-size:22px !important;
  margin:0 0 10px !important;
  font-family: "Segoe UI", Arial, sans-serif !important;
  font-weight:700 !important;
  color:#111 !important;
}

.invoice-blue-line.large{
  margin-top:32px !important;
}

.invoice-real-table{
  width:100% !important;
  border-collapse:collapse !important;
  table-layout:auto !important;   /* بدل fixed */
  margin-top:10px !important;
  font-size:10px !important;
}

.invoice-real-table th,
.invoice-real-table td{
  border:1px solid #111 !important;
  padding:7px 6px !important;
  text-align:left !important;
  vertical-align:middle !important;

  word-break:normal !important;
  overflow-wrap:normal !important;
  white-space:normal !important;
}

.invoice-totals-model{
  margin-top:18px !important;
  margin-left:10px !important;
  line-height:1.6 !important;
}
.invoice-real-table th:first-child,
.invoice-real-table td:first-child{
  width:34% !important;
  white-space:nowrap !important;
}
.signature{
  text-align:center !important;
  font-weight:800 !important;
  margin:32px 0 !important;
}

.invoice-footer-model{
  border-top:2px solid #2f6fd6 !important;
  padding-top:14px !important;
  display:flex !important;
  justify-content:space-between !important;
  font-size:9px !important;
}

.invoice-bottom-blue{
  display:none !important;
}
`;
}

loadAdmin(): void {
  this.service.getSignladmin(1).subscribe({
    next: (res: any) => {

      const admin = res?.data || {};

      this.logo = admin.logo || '';
      this.photo = admin.img || '';

      console.log('FACTURE LOGO:', this.logo);
      console.log('FACTURE PHOTO:', this.photo);
    },
    error: (err) => console.log(err)
  });
}
mobileMenuOpen = false;

toggleMobileMenu(): void {
  this.mobileMenuOpen = !this.mobileMenuOpen;
}

closeMobileMenu(): void {
  this.mobileMenuOpen = false;
}




}
