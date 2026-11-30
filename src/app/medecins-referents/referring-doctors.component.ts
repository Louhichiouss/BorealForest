import { Component, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ReferringDoctorsApiService } from './referring-doctors-api.service';
import { DoctorDraft, DoctorReferral, DoctorStats, DoctorStatus, ReferringDoctor, ReferralCentre, ReferralDraft } from './referring-doctors.models';

@Component({
  selector: 'app-referring-doctors',
  templateUrl: './referring-doctors.component.html',
  styleUrls: ['./referring-doctors.component.scss']
})
export class ReferringDoctorsComponent implements OnInit {
  readonly centres: ReferralCentre[] = ['Tunis', 'Sousse', 'Sfax'];
  tab: 'doctors' | 'referrals' = 'doctors';
  doctors: ReferringDoctor[] = [];
  doctorOptions: ReferringDoctor[] = [];
  referrals: DoctorReferral[] = [];
  doctorHistory: DoctorReferral[] = [];
  stats: DoctorStats | null = null;
  selectedDoctor: ReferringDoctor | null = null;
  doctorSearch = '';
  referralSearch = '';
  doctorOptionSearch = '';
  centreFilter = '';
  specialtyFilter = '';
  statusFilter = '';
  referralCentreFilter = '';
  referralDoctorFilter = '';
  referralFrom = '';
  referralTo = '';
  page = 1;
  pageSize = 10;
  total = 0;
  loading = false;
  unavailable = false;
  error = '';
  activeModal: 'doctor-form' | 'doctor-detail' | 'referral-form' | null = null;
  private modalReturnTarget: 'doctor-detail' | null = null;
  editingDoctorId: number | null = null;
  editingReferralId: number | null = null;
  saving = false;
  doctorDraft = this.emptyDoctor();
  referralDraft = this.emptyReferral();

  constructor(private readonly api: ReferringDoctorsApiService) {}

  ngOnInit(): void { this.loadDoctorOptions(); this.refresh(); }

  get specialties(): string[] {
    return [...new Set(this.doctorOptions.map(doctor => doctor.specialty).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  }
  get filteredDoctorOptions(): ReferringDoctor[] {
    const query = this.doctorOptionSearch.trim().toLocaleLowerCase('fr');
    return query ? this.doctorOptions.filter(d => `${d.first_name} ${d.last_name} ${d.specialty}`.toLocaleLowerCase('fr').includes(query)) : this.doctorOptions;
  }
  get pageCount(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }
  get firstResult(): number { return this.total ? (this.page - 1) * this.pageSize + 1 : 0; }
  get lastResult(): number { return Math.min(this.page * this.pageSize, this.total); }
  get pagedDoctors(): ReferringDoctor[] { const start = (this.page - 1) * this.pageSize; return this.doctors.slice(start, start + this.pageSize); }
  get pagedReferrals(): DoctorReferral[] { const start = (this.page - 1) * this.pageSize; return this.referrals.slice(start, start + this.pageSize); }
  get doctorName(): string { return this.selectedDoctor ? this.fullName(this.selectedDoctor) : ''; }
  referralPatientName(referral: DoctorReferral): string { return `${referral.patient_first_name} ${referral.patient_last_name}`.trim(); }

  refresh(): void {
    this.loadStats();
    if (this.tab === 'doctors') this.loadDoctors(); else this.loadReferrals();
  }
  setTab(tab: 'doctors' | 'referrals'): void { this.activeModal = null; this.modalReturnTarget = null; this.selectedDoctor = null; this.tab = tab; this.page = 1; this.error = ''; if (tab === 'referrals') this.loadDoctorOptions(); this.refresh(); }
  onDoctorFiltersChanged(): void { this.page = 1; this.loadDoctors(); }
  onReferralFiltersChanged(): void { this.page = 1; this.loadReferrals(); }
  resetFilters(): void {
    this.doctorSearch = this.referralSearch = this.centreFilter = this.specialtyFilter = this.statusFilter = '';
    this.referralCentreFilter = this.referralDoctorFilter = this.referralFrom = this.referralTo = '';
    this.page = 1; this.refresh();
  }
  previousPage(): void { if (this.page > 1) this.page--; }
  nextPage(): void { if (this.page < this.pageCount) this.page++; }
  firstPage(): void { this.page = 1; }
  refreshCurrentList(): void { this.page = Math.min(this.page, this.pageCount); }

  private loadStats(): void {
    const centre = this.tab === 'doctors' ? this.centreFilter : (this.referralCentreFilter || this.centreFilter);
    this.api.stats(centre).subscribe({
      next: response => {
        const values = response?.stats ?? (response?.data && !Array.isArray(response.data) ? response.data : null) ?? response;
        this.stats = values && ['total_doctors', 'active_doctors', 'total_patients_referred', 'patients_referred_this_month']
          .some(key => values[key] !== undefined && values[key] !== null)
          ? {
            total_doctors: values.total_doctors ?? null,
            active_doctors: values.active_doctors ?? null,
            total_patients_referred: values.total_patients_referred ?? null,
            patients_referred_this_month: values.patients_referred_this_month ?? null
          } : null;
        this.unavailable = false;
      },
      error: error => { this.stats = null; this.handleUnavailable(error); }
    });
  }
  private loadDoctors(): void {
    this.loading = true; this.error = '';
    const filters = { q: this.doctorSearch.trim(), centre: this.centreFilter, specialty: this.specialtyFilter, status: this.statusFilter };
    this.api.listDoctors(filters).subscribe({
      next: response => {
        this.doctors = this.extractItems<any>(response).map(row => this.normalizeDoctor(row));
        this.total = this.doctors.length;
        this.page = Math.min(this.page, this.pageCount);
        this.loading = false; this.unavailable = false;
      }, error: error => { this.doctors = []; this.total = 0; this.loading = false; this.handleUnavailable(error); }
    });
  }
  private loadReferrals(doctorId?: number, allForDoctor = false): void {
    this.loading = true; this.error = '';
    const filters = {
      q: allForDoctor ? '' : this.referralSearch.trim(), doctor_id: doctorId ? String(doctorId) : this.referralDoctorFilter,
      centre: allForDoctor ? '' : (this.referralCentreFilter || this.centreFilter), from: allForDoctor ? '' : this.referralFrom,
      to: allForDoctor ? '' : this.referralTo
    };
    this.api.listReferrals(filters).subscribe({
      next: response => {
        const rows = this.extractItems<any>(response).map(row => this.normalizeReferral(row));
        if (allForDoctor) this.doctorHistory = rows;
        else {
          this.referrals = rows;
          this.total = this.referrals.length;
          this.page = Math.min(this.page, this.pageCount);
        }
        this.loading = false; this.unavailable = false;
      }, error: error => { if (allForDoctor) this.doctorHistory = []; else { this.referrals = []; this.total = 0; } this.loading = false; this.handleUnavailable(error); }
    });
  }
  private handleUnavailable(error: unknown): void {
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    this.unavailable = true;
    const detail = (error as any)?.message;
    if (detail === 'AUTHENTICATION_REQUIRED') { this.error = 'Session expirée. Reconnectez-vous pour accéder à ce module.'; return; }
    if (detail && !(error instanceof HttpErrorResponse)) { this.error = detail; return; }
    this.error = status === 401 ? 'Session expirée. Reconnectez-vous pour accéder à ce module.'
      : status === 403 ? 'Votre compte n’est pas autorisé pour ce périmètre.'
      : 'Le service Médecins référents est temporairement indisponible. Les endpoints VPS ne sont pas encore accessibles.';
  }

  openDoctorCreate(): void {
    this.modalReturnTarget = null; this.selectedDoctor = null;
    this.editingDoctorId = null; this.doctorDraft = this.emptyDoctor();
    this.activeModal = 'doctor-form'; this.error = '';
  }
  openDoctorEdit(doctor: ReferringDoctor): void {
    const returnToDetail = this.activeModal === 'doctor-detail';
    this.modalReturnTarget = returnToDetail ? 'doctor-detail' : null;
    this.selectedDoctor = returnToDetail ? doctor : null;
    this.editingDoctorId = doctor.id;
    this.doctorDraft = { first_name: doctor.first_name, last_name: doctor.last_name, specialty: doctor.specialty, phone: doctor.phone, whatsapp: doctor.whatsapp, email: doctor.email, address: doctor.address, establishment: doctor.establishment, city: doctor.city, centre: doctor.centre, status: doctor.status, notes: doctor.notes };
    this.activeModal = 'doctor-form'; this.error = '';
  }
  cancelDoctorForm(): void {
    this.activeModal = this.modalReturnTarget === 'doctor-detail' && this.selectedDoctor ? 'doctor-detail' : null;
    this.modalReturnTarget = null; this.error = '';
    if (!this.activeModal) this.selectedDoctor = null;
  }
  saveDoctor(): void {
    if (this.saving) return;
    this.saving = true; this.error = '';
    const request = this.editingDoctorId ? this.api.updateDoctor(this.editingDoctorId, this.doctorDraft) : this.api.createDoctor(this.doctorDraft);
    request.subscribe({ next: () => {
      this.saving = false;
      const returnToDetail = this.modalReturnTarget === 'doctor-detail' && !!this.selectedDoctor;
      this.modalReturnTarget = null;
      this.activeModal = returnToDetail ? 'doctor-detail' : null;
      if (!returnToDetail) this.selectedDoctor = null;
      this.loadDoctorOptions(); this.refresh();
      if (returnToDetail) this.refreshSelectedDoctor();
    }, error: e => { this.saving = false; this.error = this.backendMessage(e); } });
  }
  archiveDoctor(doctor: ReferringDoctor): void {
    if (!confirm(`Archiver le médecin ${doctor.first_name} ${doctor.last_name} ?`)) return;
    this.api.archiveDoctor(doctor.id).subscribe({ next: () => { this.loadDoctorOptions(); this.refresh(); }, error: e => this.error = this.backendMessage(e) });
  }
  openDoctorDetail(doctor: ReferringDoctor): void {
    this.modalReturnTarget = null; this.selectedDoctor = doctor; this.doctorHistory = []; this.activeModal = 'doctor-detail'; this.page = 1; this.loadReferrals(doctor.id, true);
  }
  closeDoctorDetail(): void { this.activeModal = null; this.modalReturnTarget = null; this.selectedDoctor = null; }
  showReferralHistory(): void { this.setTab('referrals'); }

  openReferralCreate(doctor?: ReferringDoctor): void {
    const returnToDetail = this.activeModal === 'doctor-detail';
    if (doctor) this.selectedDoctor = doctor;
    this.modalReturnTarget = returnToDetail && this.selectedDoctor ? 'doctor-detail' : null;
    this.editingReferralId = null;
    this.referralDraft = this.emptyReferral();
    if (doctor) this.referralDraft.doctor_id = doctor.id;
    this.activeModal = 'referral-form'; this.error = ''; this.loadDoctorOptions();
  }
  openReferralEdit(referral: DoctorReferral): void {
    const returnToDetail = this.activeModal === 'doctor-detail' && this.selectedDoctor?.id === referral.doctor_id;
    this.modalReturnTarget = returnToDetail ? 'doctor-detail' : null;
    this.editingReferralId = referral.id;
    this.referralDraft = { patient_first_name: referral.patient_first_name, patient_last_name: referral.patient_last_name, doctor_id: referral.doctor_id, referral_date: referral.referral_date, centre: referral.centre, notes: referral.notes || '' };
    this.activeModal = 'referral-form'; this.error = ''; this.loadDoctorOptions();
  }
  cancelReferralForm(): void {
    this.activeModal = this.modalReturnTarget === 'doctor-detail' && this.selectedDoctor ? 'doctor-detail' : null;
    this.modalReturnTarget = null; this.error = '';
    if (!this.activeModal) this.selectedDoctor = null;
  }
  saveReferral(): void {
    if (this.saving) return;
    this.saving = true; this.error = '';
    const request = this.editingReferralId ? this.api.updateReferral(this.editingReferralId, this.referralDraft) : this.api.createReferral(this.referralDraft);
    request.subscribe({ next: () => {
      this.saving = false;
      const returnToDetail = this.modalReturnTarget === 'doctor-detail' && !!this.selectedDoctor;
      this.modalReturnTarget = null;
      this.activeModal = returnToDetail ? 'doctor-detail' : null;
      if (!returnToDetail) this.selectedDoctor = null;
      this.loadDoctorOptions(); this.refresh();
      if (returnToDetail) this.refreshSelectedDoctor();
    }, error: e => { this.saving = false; this.error = this.backendMessage(e); } });
  }
  deleteReferral(referral: DoctorReferral): void {
    if (!confirm(`Supprimer l’orientation de ${this.referralPatientName(referral)} ?`)) return;
    this.api.deleteReferral(referral.id).subscribe({ next: () => { this.loadDoctorOptions(); this.refresh(); if (this.activeModal === 'doctor-detail' && this.selectedDoctor) this.refreshSelectedDoctor(); }, error: e => this.error = this.backendMessage(e) });
  }
  private loadDoctorOptions(): void {
    this.api.listDoctors({}).subscribe({
      next: response => { this.doctorOptions = this.extractItems<any>(response).map(row => this.normalizeDoctor(row)); },
      error: () => { this.doctorOptions = []; }
    });
  }
  private refreshSelectedDoctor(): void {
    if (!this.selectedDoctor) return;
    this.api.getDoctor(this.selectedDoctor.id).subscribe({
      next: response => { const updated = this.extractDoctor(response); if (updated) this.selectedDoctor = updated; if (this.selectedDoctor) this.loadReferrals(this.selectedDoctor.id, true); this.loadStats(); this.loadDoctorOptions(); },
      error: () => { if (this.selectedDoctor) this.loadReferrals(this.selectedDoctor.id, true); }
    });
  }
  contactDoctor(doctor: ReferringDoctor): void {
    const phone = (doctor.whatsapp || doctor.phone).replace(/[^\d+]/g, '');
    this.activeModal = null; this.modalReturnTarget = null; this.selectedDoctor = null;
    if (phone) window.open(`https://wa.me/${phone.replace(/^\+/, '')}`, '_blank', 'noopener');
  }
  whatsappUrl(doctor: ReferringDoctor): string { return `https://wa.me/${(doctor.whatsapp || doctor.phone).replace(/[^\d]/g, '')}`; }
  doctorForReferral(referral: DoctorReferral): void {
    const doctor = this.doctors.find(item => item.id === referral.doctor_id) || this.doctorOptions.find(item => item.id === referral.doctor_id);
    if (doctor) { this.openDoctorDetail(doctor); return; }
    this.api.getDoctor(referral.doctor_id).subscribe({
      next: response => { const loaded = this.extractDoctor(response); if (loaded) this.openDoctorDetail(loaded); },
      error: error => this.error = this.backendMessage(error)
    });
  }
  mailto(doctor: ReferringDoctor): string { return doctor.email ? `mailto:${doctor.email}` : ''; }
  formatDate(date: string | null | undefined): string { return date ? new Intl.DateTimeFormat('fr-FR').format(new Date(`${date.slice(0, 10)}T12:00:00`)) : '—'; }
  fullName(doctor: ReferringDoctor): string { return `${doctor.first_name} ${doctor.last_name}`.trim().replace(/^(?:dr\.?\s*)+/i, '').trim(); }
  trackDoctor(_index: number, item: ReferringDoctor): number { return item.id; }
  trackReferral(_index: number, item: DoctorReferral): number { return item.id; }
  private extractItems<T>(response: any): T[] {
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.items)) return response.items;
    if (Array.isArray(response?.data?.items)) return response.data.items;
    return [];
  }
  private extractDoctor(response: any): ReferringDoctor | null {
    const value = response?.data?.doctor ?? response?.doctor ?? response?.data;
    const row = value && !Array.isArray(value) && typeof value === 'object' ? value : this.extractItems<any>(response)[0];
    return row ? this.normalizeDoctor(row) : null;
  }
  private normalizeDoctor(row: any): ReferringDoctor {
    return { ...row, address: row?.address ?? row?.office_address ?? '', patient_count: row?.patient_count ?? row?.referrals_count ?? null, patients_this_month: row?.patients_this_month ?? row?.referrals_this_month ?? null, last_referral_date: row?.last_referral_date ?? row?.last_referral_at ?? null } as ReferringDoctor;
  }
  private normalizeReferral(row: any): DoctorReferral {
    const fullName = String(row?.patient_name ?? '').trim();
    const splitAt = fullName.indexOf(' ');
    return { ...row, patient_first_name: row?.patient_first_name ?? (splitAt < 0 ? fullName : fullName.slice(0, splitAt).trim()), patient_last_name: row?.patient_last_name ?? (splitAt < 0 ? '' : fullName.slice(splitAt + 1).trim()), notes: row?.notes ?? row?.observation ?? '' } as DoctorReferral;
  }
  private emptyDoctor(): DoctorDraft { return { first_name: '', last_name: '', specialty: '', phone: '', whatsapp: '', email: '', address: '', establishment: '', city: '', centre: 'Tunis', status: 'active', notes: '' }; }
  private emptyReferral(): ReferralDraft { return { patient_first_name: '', patient_last_name: '', doctor_id: null, referral_date: new Date().toISOString().slice(0, 10), centre: 'Tunis', notes: '' }; }
  private backendMessage(error: any): string { return error?.error?.message || error?.error?.error || (error?.status === 0 ? 'Service VPS injoignable.' : `Opération refusée (HTTP ${error?.status || 'inconnu'}).`); }
}
