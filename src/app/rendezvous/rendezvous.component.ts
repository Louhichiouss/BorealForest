import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';
import { ActivatedRoute } from '@angular/router';

type ViewMode = 'list' | 'calendar';

interface CalendarDay {
  date: string;
  dayNumber: number | null;
  isToday: boolean;
  isSelected: boolean;
  appointments: any[];
}

@Component({
  selector: 'calendar-component',
  templateUrl: './rendezvous.component.html',
  styleUrls: ['./rendezvous.component.css']
})
export class RendezvousComponent implements OnInit, OnDestroy {
  am = 0;
  apiAuthenticated = false;
  appointmentCreateEnabled = false;
  appointmentUpdateEnabled = false;
  appointmentCancelEnabled = false;
  appointmentsCorrectEnabled = false;
  sessionValidationEnabled = false;
  sessionCutoverEventId = 0;
  eventsLoadError = '';

patientSuggestions: any[] = [];
selectedPatient: any = null;
showPatientSuggestions = false;


  events: any[] = [];
  patients: any[] = [];
  filteredEvents: any[] = [];
  currentDate: String = '';

  viewMode: ViewMode = 'list';

  searchText = '';
  centerFilter = '';
  statusFilter = '';
  private requestedPatientId: number | null = null;

  currentMonthDate = new Date();
  selectedDate = '';
  selectedDayAppointments: any[] = [];
  calendarDays: CalendarDay[] = [];

  showModal = false;
  isEditMode = false;
  manualLinkMode = false;
  logo = '';
photo = '';

  formData: any = {
  id: null,
  text: '',
  phone: '',
  seancesFaites: 0,
  seancesPrevues: 0,
  center: 'Tunis',
  date: '',
  time: '09:00',
  duration: '80 minutes',

  
  status: 'Pending'
};

  readonly monthNames = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];

  readonly dayLabels = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

  constructor(
    private appcomponent: AppComponent,
    private service: ServiceService,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService,
    private popup: AdminPopupService,
    private route: ActivatedRoute
  ) {}

private centerSubscription?: Subscription;
private authSubscription?: Subscription;
private patientDataSubscription?: Subscription;
private originalAppointment: { patientId: number | null; patientName: string; center: string; date: string; time: string; duration: number; status: string; correctionVersion: number | null } | null = null;
private correctionRetry: { fingerprint: string; requestId: string } | null = null;
private appointmentUpdateRetry: { fingerprint: string; requestId: string } | null = null;
loadPatientsAndEvents(): void {
  // Events and patient search are served independently with their own permissions.
  // Do not preload a partial patient page or unnecessary medical records here.
  this.patients = [];
  this.loadEvents();
}
// getPatientTotalSeances(phone: string): number {
//   const patient = this.patients.find((p: any) =>
//     String(p.P_tel || '').trim() === String(phone || '').trim()
//   );

//   return parseInt(patient?.P_nbs || '0', 10) || 0;
// }

// getCompletedSeances(phone: string): number {
//   if (!phone) return 0;

//   return this.events.filter((e: any) =>
//     String(e.phone || '').trim() === String(phone || '').trim()
//     && e.status === 'Completed'
//   ).length;
// }

getSessionProgress(ev: any): string {
    if (ev?.seances_prevues == null ||
        ev?.seances_faites == null) return '';

    const total = Number(ev.seances_prevues);
    const done = Number(ev.seances_faites);

    if (!Number.isFinite(total) ||
        !Number.isFinite(done)) return '';

    return `${done}/${total} séances`;
}
ngOnInit(): void {
   const requestedPatientId=Number(this.route.snapshot.queryParamMap.get('patient_id'));
   this.requestedPatientId=Number.isInteger(requestedPatientId)&&requestedPatientId>0?requestedPatientId:null;
   this.authSubscription = this.authState.user$.subscribe(user => {
     if (user) { this.onApiAuthenticated(); this.loadMutationCapabilities(); }
     else this.onApiLoggedOut();
   });
   this.patientDataSubscription = this.service.patientDataRefresh$.subscribe(() => {
     if (this.apiAuthenticated) this.loadEvents();
   });
   this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
     const changed = this.centerFilter !== center;
     this.centerFilter = center;
     if (changed && this.apiAuthenticated) this.loadPatientsAndEvents();
     else if (this.events.length) this.applyFilters();
   });

  const today = new Date();

  this.currentDate = today.toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); this.patientDataSubscription?.unsubscribe(); }

  onCenterFilterChange(value: string): void {
    this.centerFilter = this.centerContext.setSelectedCentre(value);
  }

  onApiAuthenticated(): void { this.apiAuthenticated = true; this.loadPatientsAndEvents(); }
  onApiLoggedOut(): void { this.apiAuthenticated = false; this.appointmentCreateEnabled = false; this.appointmentUpdateEnabled = false; this.appointmentCancelEnabled = false; this.appointmentsCorrectEnabled = false; this.sessionValidationEnabled = false; this.sessionCutoverEventId = 0; this.events = []; this.patients = []; this.filteredEvents = []; this.selectedPatient = null; this.patientSuggestions = []; this.showPatientSuggestions = false; this.showModal = false; this.correctionRetry = null; }

  private loadMutationCapabilities(): void {
    this.appointmentCreateEnabled = this.appointmentUpdateEnabled = this.appointmentCancelEnabled = this.appointmentsCorrectEnabled = this.sessionValidationEnabled = false;
    this.sessionCutoverEventId = 0;
    this.service.getMutationCapabilities().subscribe({
      next: (response: any) => {
        const caps = Number(response?.success) === 1 ? response?.capabilities || {} : {};
        this.appointmentCreateEnabled = caps.appointmentsCreate === true;
        this.appointmentUpdateEnabled = caps.appointmentsUpdate === true;
        this.appointmentCancelEnabled = caps.appointmentsCancel === true;
        this.appointmentsCorrectEnabled = this.isCapabilityEnabled(caps.appointmentsCorrect);
        this.sessionValidationEnabled = caps.sessionValidation === true;
        this.sessionCutoverEventId = this.sessionValidationEnabled ? Number(caps.sessionCutoverEventId) || 0 : 0;
      },
      error: () => { this.appointmentCreateEnabled = this.appointmentUpdateEnabled = this.appointmentCancelEnabled = this.appointmentsCorrectEnabled = this.sessionValidationEnabled = false; }
    });
  }

  private isCapabilityEnabled(value: any): boolean { return value === true || value === 1 || value === '1'; }

onPatientSearch(): void {
  const q = String(this.formData.text || '').trim();

  this.selectedPatient = null;
  this.formData.patient_id = null;

  if (q.length < 2) {
    this.patientSuggestions = [];
    this.showPatientSuggestions = false;
    return;
  }

  this.service.searchPatient(q).subscribe({
    next: (result: any) => {
      this.patientSuggestions = Array.isArray(result?.data) ? result.data
        : Array.isArray(result?.items) ? result.items
          : Array.isArray(result) ? result : [];
      this.showPatientSuggestions = this.patientSuggestions.length > 0;
    },
    error: () => {
      this.patientSuggestions = [];
      this.showPatientSuggestions = false;
    }
  });
}

selectPatient(patient: any): void {
  const fullName = `${patient.P_nom || ''} ${patient.P_prenom || ''}`.trim();

  this.selectedPatient = patient;
  this.formData.patient_id = Number(patient.P_id) || null;
  this.formData.text = fullName;
  this.formData.center = ['Tunis', 'Sousse', 'Sfax'].includes(String(patient.P_region || '')) ? patient.P_region : '';
this.formData.phone = patient.P_tel || '';
this.formData.seancesFaites = parseInt(String(patient.P_nbs ?? patient.p_nbs ?? 0), 10) || 0;
this.formData.seancesPrevues = parseInt(String(patient.P_n ?? patient.p_n ?? 0), 10) || 0;

console.log('Selected patient:', patient);
console.log('Sessions:', this.formData.seancesFaites, this.formData.seancesPrevues);
  this.patientSuggestions = [];
  this.showPatientSuggestions = false;
}

  loadNotifications(): void {
    this.service.getpinterface().subscribe((result: any) => {
      this.am = (result?.data || []).length;
    });
  }

  loadEvents(): void {
    this.eventsLoadError = '';
    this.service.getdate().subscribe((result: any) => {
      const data = result?.data || result || [];
      this.events = data
        .map((e: any) => this.normalizeEvent(e))
        .sort((a: any, b: any) => (b.date + b.time).localeCompare(a.date + a.time));

      this.applyFilters();
      this.buildCalendar();
    }, (error: any) => {
      this.events = [];
      this.filteredEvents = [];
      this.eventsLoadError = error?.error?.message || 'Impossible de lire les rendez-vous historiques.';
      this.buildCalendar();
    });
  }

  normalizeEvent(e: any): any {
    const start = String(e.start || '');
    const end = String(e.end || '');
    const text = String(e.text || e.title || '');

 return {
  id: e.id,
  patient_id: Number(e.patient_id) > 0 ? Number(e.patient_id) : null,
  crm_appointment_id: e.crm_appointment_id || null,
  text,
  patient: this.extractPatient(text),
  phone: e.patient_phone || this.extractPhone(text),
  seances_faites: e.seances_faites ?? null,
  seances_prevues: e.seances_prevues ?? null,
  counter_source: e.counter_source || 'unknown',
  identity_conflict: Number(e.identity_conflict) === 1,
  correction_version: e.correction_version === null || e.correction_version === undefined ? null : Number(e.correction_version),
  center: e.center || e.centre || this.extractCenter(text),
  date: this.extractDate(start),
  time: this.extractTime(start),
  endTime: this.extractTime(end),
  duration: this.extractDuration(start, end),
  status: e.status || this.colorToStatus(e.barColor || e.backColor),
  barColor: e.barColor || e.backColor || '#3c78d8'
};
  }

extractPatient(text: string): string {
  const beforePhone = String(text || '').split('|')[0];

  return beforePhone
    .replace(/Tunis|Sousse|Sfax/gi, '')
    .replace(/[:\-]/g, ' ')
    .trim() || 'Patient';
}

counterSourceLabel(event: any): string {
  if (event?.identity_conflict) return 'Liaisons patient et CRM contradictoires : rattachement requis';
  const source = String(event?.counter_source || 'unknown');
  if (source === 'patient' || source === 'patient_match') return 'Compteurs actuels du dossier patient';
  if (source === 'historique' || source === 'historique_titre') return 'Compteurs historiques lus dans le titre';
  return 'Provenance des compteurs inconnue';
}
  extractCenter(text: string): string {
    const match = String(text || '').trim().match(/^(?:(?:centre|center)\s+)?(tunis|tuni(?:s(?:ie)?)?|tunisie|sousse|sfax)\s*(?::|\||-|–|—)\s*/i);
    const value = String(match?.[1] || '').toLowerCase();
    if (value.startsWith('tuni')) return 'Tunis';
    if (value.startsWith('sousse')) return 'Sousse';
    if (value.startsWith('sfax')) return 'Sfax';
    return '';
  }

  extractDate(value: string): string {
    if (!value) return '';
    return value.includes('T') ? value.split('T')[0] : value.split(' ')[0];
  }

  extractTime(value: string): string {
    if (!value) return '';
    if (value.includes('T')) return value.split('T')[1].substring(0, 5);
    if (value.includes(' ')) return value.split(' ')[1].substring(0, 5);
    return '';
  }

  extractDuration(startValue: string, endValue: string): string {
    const start = new Date(startValue);
    const end = new Date(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '80 minutes';
    const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
    return `${minutes} minutes`;
  }

  durationMinutes(value: any): number {
    return Math.max(1, parseInt(String(value || '80'), 10) || 80);
  }

colorToStatus(color: string): string {
  const c = String(color || '').toLowerCase();

  if (c === '#f1c232') return 'Pending';     // orange
  if (c === '#3c78d8') return 'Confirmed';   // blue
  if (c === '#6aa84f') return 'Completed';   // green
  if (c === '#cc0000') return 'Cancelled';   // red

  return 'Pending';
}

 statusToColor(status: string): string {
  if (status === 'Pending') return '#f1c232';
  if (status === 'Confirmed') return '#3c78d8';
  if (status === 'Completed') return '#6aa84f';
  if (status === 'Cancelled') return '#cc0000';

  return '#f1c232';
}
  applyFilters(): void {
    const q = (this.searchText || '').toLowerCase().trim();

    this.filteredEvents = this.events.filter((e: any) => {
      const matchSearch =
        !q ||
        String(e.patient || '').toLowerCase().includes(q) ||
        String(e.text || '').toLowerCase().includes(q) ||
        String(e.center || '').toLowerCase().includes(q);

      const matchCenter = !this.centerFilter || e.center === this.centerFilter;
      const matchStatus = !this.statusFilter || e.status === this.statusFilter;

      return matchSearch && matchCenter && matchStatus;
    });

    this.buildCalendar();
  }

  switchView(mode: ViewMode): void {
    this.viewMode = mode;
    if (mode === 'calendar' && window.matchMedia('(max-width: 767px)').matches && !this.selectedDate) {
      this.selectedDate = this.localDateKey(new Date());
      this.currentMonthDate = new Date(`${this.selectedDate}T12:00:00`);
    }
    this.buildCalendar();
  }

  moveAgendaDay(offset: number): void {
    const selected = this.selectedDate ? new Date(`${this.selectedDate}T12:00:00`) : new Date();
    selected.setDate(selected.getDate() + offset);
    this.selectedDate = this.localDateKey(selected);
    this.currentMonthDate = new Date(selected.getFullYear(), selected.getMonth(), 1);
    this.buildCalendar();
  }

  private localDateKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  formatAgendaDate(value: string): string {
    if (!value) return '';
    return new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  }

  get monthTitle(): string {
    return `${this.monthNames[this.currentMonthDate.getMonth()]} ${this.currentMonthDate.getFullYear()}`;
  }

  prevMonth(): void {
    this.currentMonthDate = new Date(this.currentMonthDate.getFullYear(), this.currentMonthDate.getMonth() - 1, 1);
    this.selectedDate = '';
    this.selectedDayAppointments = [];
    this.buildCalendar();
  }

  nextMonth(): void {
    this.currentMonthDate = new Date(this.currentMonthDate.getFullYear(), this.currentMonthDate.getMonth() + 1, 1);
    this.selectedDate = '';
    this.selectedDayAppointments = [];
    this.buildCalendar();
  }

  buildCalendar(): void {
    const year = this.currentMonthDate.getFullYear();
    const month = this.currentMonthDate.getMonth();
    const today = this.localDateKey(new Date());

    const firstDay = new Date(year, month, 1).getDay();
    const startOffset = (firstDay + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

    let calendarEvents = this.events.filter((e: any) => e.date?.startsWith(monthPrefix));
    if (this.centerFilter) calendarEvents = calendarEvents.filter((e: any) => e.center === this.centerFilter);
    if (this.statusFilter) calendarEvents = calendarEvents.filter((e: any) => e.status === this.statusFilter);
    if (this.searchText) {
      const q = this.searchText.toLowerCase().trim();
      calendarEvents = calendarEvents.filter((e: any) =>
        String(e.patient || '').toLowerCase().includes(q) ||
        String(e.text || '').toLowerCase().includes(q)
      );
    }

    const days: CalendarDay[] = [];

    for (let i = 0; i < startOffset; i++) {
      days.push({
        date: '',
        dayNumber: null,
        isToday: false,
        isSelected: false,
        appointments: []
      });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const appointments = calendarEvents
        .filter((e: any) => e.date === date)
        .sort((a: any, b: any) => String(a.time).localeCompare(String(b.time)));

      days.push({
        date,
        dayNumber: day,
        isToday: date === today,
        isSelected: date === this.selectedDate,
        appointments
      });
    }

    this.calendarDays = days;

    if (this.selectedDate) {
      this.selectedDayAppointments = calendarEvents.filter((e: any) => e.date === this.selectedDate);
    }
  }

  selectCalendarDay(day: CalendarDay): void {
    if (!day.date) return;
    this.selectedDate = day.date;
    this.selectedDayAppointments = day.appointments;
    this.buildCalendar();
  }

  openAddModal(date?: string): void {
  if (!this.appointmentCreateEnabled) return;
  this.isEditMode = false;
  this.manualLinkMode = false;
  this.selectedPatient = null;
  this.patientSuggestions = [];
  this.showPatientSuggestions = false;

  const today = new Date().toISOString().split('T')[0];

  this.formData = {
    id: null,
    text: '',
    phone: '',
    seancesFaites: 0,
    seancesPrevues: 0,
    center: this.centerFilter || 'Tunis',
    date: date || this.selectedDate || today,
    time: '09:00',
    duration: '80 minutes',
    status: 'Pending'
  };
  this.originalAppointment = null;

  this.showModal = true;
  if(this.requestedPatientId){
    this.service.getSignlePatient(this.requestedPatientId).subscribe({
      next:(response:any)=>{
        const patient=response?.data||response?.patient||response;
        if(patient?.P_id&&Number(patient.P_id)===this.requestedPatientId)this.selectPatient(patient);
      },
      error:()=>{this.popup.notify('Impossible de charger le dossier patient sélectionné.','error','Rendez-vous');}
    });
  }
}

  openEditModal(ev: any): void {
    if (!this.canEditAppointment(ev)) return;
    this.isEditMode = true;
    this.manualLinkMode = !(Number(ev?.patient_id) > 0);
    this.appointmentUpdateRetry = null;
    this.selectedPatient = null;
this.patientSuggestions = [];
this.showPatientSuggestions = false;
const patientName = String(ev.patient || this.extractPatient(String(ev.text || ''))).trim();
const center = String(ev.center || this.extractCenter(String(ev.text || '')) || '');
const patientId = Number(ev.patient_id) > 0 ? Number(ev.patient_id) : null;
this.formData = { ...ev, patient_id: patientId, text: patientName, center, originalStatus: ev.status };
// Keep the backend-linked patient selected when the form opens. This preserves
// the real patient_id for an unchanged appointment without a forced re-search.
this.selectedPatient = patientId ? { P_id: patientId, P_nom: patientName, P_prenom: '', P_region: center, P_tel: String(ev.phone || '') } : null;
this.originalAppointment = {
  patientId,
  patientName,
  center,
  date: String(ev.date || ''),
  time: String(ev.time || ''),
  duration: this.durationMinutes(ev.duration),
  status: String(ev.status || 'Pending'),
  correctionVersion: Number.isInteger(Number(ev.correction_version)) && Number(ev.correction_version) >= 0 ? Number(ev.correction_version) : 0
};
    this.showModal = true;
  }

  isEventHistoricalCorrection(ev: any): boolean {
    return ['Completed', 'Cancelled'].includes(String(ev?.status || '')) || Number(ev?.correction_version) > 0;
  }

  canEditAppointment(ev: any): boolean {
    return this.appointmentUpdateEnabled || this.appointmentsCorrectEnabled;
  }

  canManuallyLinkAppointment(ev: any): boolean {
    return !(Number(ev?.patient_id) > 0) && !ev?.identity_conflict && this.canEditAppointment(ev);
  }

  get needsAppointmentCorrection(): boolean {
    return !!this.isEditMode && !!this.originalAppointment
      && (['Completed', 'Cancelled'].includes(this.originalAppointment.status)
        || (this.originalAppointment.correctionVersion !== null && this.originalAppointment.correctionVersion > 0)
        || (!this.appointmentUpdateEnabled && this.appointmentsCorrectEnabled));
  }

  get canSaveAppointment(): boolean {
    if (this.manualLinkMode) return (this.appointmentUpdateEnabled || this.appointmentsCorrectEnabled)
      && !!this.selectedPatient && String(this.formData.center || '') === String(this.selectedPatient.P_region || '');
    if (!this.isEditMode) return this.appointmentCreateEnabled;
    return this.appointmentUpdateEnabled || (this.appointmentsCorrectEnabled && this.needsAppointmentCorrection);
  }

  closeModal(): void {
    this.showModal = false;
    this.manualLinkMode = false;
    this.originalAppointment = null;
    this.appointmentUpdateRetry = null;
  }

  private refreshLinkedEvent(eventId: number, patient: any): void {
    const planned = Number(patient?.P_n ?? patient?.p_n);
    const done = Number(patient?.P_nbs ?? patient?.p_nbs);
    const countersValid = Number.isInteger(planned) && Number.isInteger(done) && planned >= 0 && done >= 0 && done <= planned;
    const apply = (event: any) => Number(event.id) !== eventId ? event : ({
      ...event,
      patient_id: Number(patient.P_id),
      patient: `${patient.P_nom || ''} ${patient.P_prenom || ''}`.trim(),
      phone: patient.P_tel || event.phone,
      seances_prevues: countersValid ? planned : null,
      seances_faites: countersValid ? done : null,
      counter_source: countersValid ? 'patient' : 'unknown',
      center: patient.P_region
    });
    this.events = this.events.map(apply);
    this.filteredEvents = this.filteredEvents.map(apply);
    this.buildCalendar();
  }
extractPhone(text: string): string {
  const parts = String(text || '').split('|');
  return parts.length > 1 ? parts[1].trim() : '';
}
  appointmentSaving = false;

  private appointmentChanges(): { details: boolean; patient: boolean; status: boolean } {
    if (!this.isEditMode || !this.originalAppointment) return { details: true, patient: false, status: false };
    const original = this.originalAppointment;
    const currentPatientId = Number(this.selectedPatient?.P_id || this.formData.patient_id) || null;
    const patient = currentPatientId !== original.patientId || String(this.formData.text || '').trim() !== original.patientName;
    const details = patient
      || String(this.formData.center || '') !== original.center
      || String(this.formData.date || '') !== original.date
      || String(this.formData.time || '') !== original.time
      || this.durationMinutes(this.formData.duration) !== original.duration;
    return { details, patient, status: String(this.formData.status || '') !== original.status };
  }

  private appointmentPayload(status = this.formData.status): any {
    const duration = this.durationMinutes(this.formData.duration);
    const startDate = new Date(`${this.formData.date}T${this.formData.time}:00`);
    const endDate = new Date(startDate.getTime() + duration * 60000);
    return {
      id: this.formData.id,
      patient_id: this.selectedPatient?.P_id || this.formData.patient_id || null,
      crm_appointment_id: this.formData.crm_appointment_id || null,
      centre: this.formData.center,
      status,
      text: `${this.formData.center}: ${this.formData.text}`,
      start: `${this.formData.date}T${this.formData.time}:00`,
      end: `${this.formData.date}T${String(endDate.getHours()).padStart(2,'0')}:${String(endDate.getMinutes()).padStart(2,'0')}:00`,
      barColor: this.statusToColor(status),
      patient_phone: this.formData.phone || '',
      seances_faites: this.formData.seancesFaites || 0,
      seances_prevues: this.formData.seancesPrevues || 0
    };
  }

  private sqlDateTime(value: Date): string {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')} ${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}:${String(value.getSeconds()).padStart(2, '0')}`;
  }

  private appointmentCorrectionPayload(): { id: number; patient_id: number; centre: string; start: string; end: string; status: 'Pending' | 'Confirmed' | 'Completed' | 'Cancelled'; reason: string; expected_version: number } | null {
    const id = Number(this.formData.id);
    const patientId = Number(this.selectedPatient?.P_id || this.formData.patient_id);
    const expectedVersion = this.originalAppointment?.correctionVersion;
    const center = String(this.formData.center || '');
    const status = String(this.formData.status || '') as 'Pending' | 'Confirmed' | 'Completed' | 'Cancelled';
    if (!Number.isInteger(id) || id < 1 || !Number.isInteger(patientId) || patientId < 1
      || !['Tunis', 'Sousse', 'Sfax'].includes(center)
      || !['Pending', 'Confirmed', 'Completed', 'Cancelled'].includes(status)
      || !Number.isInteger(expectedVersion) || Number(expectedVersion) < 0) return null;

    const start = new Date(`${this.formData.date}T${this.formData.time}:00`);
    if (Number.isNaN(start.getTime())) return null;
    const end = new Date(start.getTime() + this.durationMinutes(this.formData.duration) * 60000);
    return {
      id, patient_id: patientId, centre: center,
      start: this.sqlDateTime(start), end: this.sqlDateTime(end), status,
      reason: 'Modification du rendez-vous',
      expected_version: Number(expectedVersion)
    };
  }

  private correctionRequestId(payload: Record<string, unknown>): string {
    const fingerprint = JSON.stringify(payload);
    if (!this.correctionRetry || this.correctionRetry.fingerprint !== fingerprint) {
      this.correctionRetry = { fingerprint, requestId: this.service.newAppointmentCorrectionRequestId() };
    }
    return this.correctionRetry.requestId;
  }

  private correctionUnavailable(): void {
    this.popup.notify(
      'La capacité de correction sécurisée des rendez-vous n’est pas disponible. Aucun changement n’a été envoyé.',
      'error',
      'Correction sécurisée requise'
    );
  }

  private completeAppointmentFromForm(id: number): void {
    this.service.completeEvent(id).subscribe({
      next: (result: any) => {
        this.appointmentSaving = false;
        if (Number(result?.success) !== 1) {
          this.popup.notify(result?.message || 'La validation sécurisée de la séance a échoué.', 'error', 'Séance non validée');
          this.loadEvents();
          return;
        }
        this.closeModal();
        this.service.notifyPatientDataChanged();
        this.popup.notify(result?.duplicate ? 'Cette séance était déjà comptabilisée; aucun second crédit n’a été ajouté.' : (result?.without_pack ? 'Rendez-vous terminé sans consommation de séance.' : 'Séance validée et rendez-vous terminé.'), 'success', 'Rendez-vous mis à jour');
        this.loadEvents();
      },
      error: (error: any) => {
        this.appointmentSaving = false;
        this.popup.notify(error?.error?.message || 'La validation sécurisée de la séance a échoué.', 'error', 'Séance non validée');
        this.loadEvents();
      }
    });
  }

  async saveAppointment(): Promise<void> {
    if (this.appointmentSaving) return;
    const allowed = this.canSaveAppointment;
    if (!allowed) {
      this.popup.notify('Cette action sur le rendez-vous n’est pas autorisée.', 'error', 'Action indisponible');
      return;
    }
    if (this.manualLinkMode) {
      if (!this.selectedPatient || !Number(this.selectedPatient.P_id)) {
        this.popup.notify('Recherchez puis sélectionnez le dossier patient exact.', 'error', 'Dossier à confirmer');
        return;
      }
      const selectedCentre = String(this.selectedPatient.P_region || '');
      if (!['Tunis', 'Sousse', 'Sfax'].includes(selectedCentre) || String(this.formData.center || '') !== selectedCentre) {
        this.popup.notify('Le centre sélectionné doit être confirmé et correspondre au centre du dossier patient.', 'error', 'Centre incompatible');
        return;
      }
    }
    if (!this.formData.text || !this.formData.date || !this.formData.time) {
      this.popup.notify('Veuillez renseigner le patient, la date et l’heure du rendez-vous.', 'error', 'Champs obligatoires');
      return;
    }
    if (this.isEditMode && this.originalAppointment) {
      const original = this.originalAppointment;
      const currentPatientId = Number(this.selectedPatient?.P_id || this.formData.patient_id) || null;
      const nameChanged = String(this.formData.text || '').trim() !== original.patientName;
      if (nameChanged && !this.selectedPatient) {
        this.popup.notify('Sélectionnez le patient dans les résultats afin de relier le rendez-vous au bon dossier.', 'error', 'Patient à confirmer');
        return;
      }
      if ((nameChanged || String(this.formData.center || '') !== original.center) && !this.selectedPatient) {
        this.popup.notify('Sélectionnez le patient dans les résultats pour vérifier la cohérence avec son centre.', 'error', 'Patient à confirmer');
        return;
      }
      if (!nameChanged && currentPatientId !== original.patientId && !this.selectedPatient) {
        this.popup.notify('Sélectionnez le patient dans les résultats pour confirmer le changement de dossier.', 'error', 'Patient à confirmer');
        return;
      }
    }

    const changes = this.appointmentChanges();
    if (this.isEditMode && !changes.details && !changes.status) {
      this.closeModal();
      return;
    }

    const original=this.originalAppointment;
    const linkOnly=!!original&&!original.patientId
      &&!!this.selectedPatient&&Number(this.selectedPatient.P_id)>0
      &&String(this.formData.status||'')===original.status
      &&(original.center
        ? String(this.formData.center||'')===original.center
        : ['Tunis','Sousse','Sfax'].includes(String(this.formData.center||'')))
      &&String(this.formData.date||'')===original.date
      &&String(this.formData.time||'')===original.time
      &&this.durationMinutes(this.formData.duration)===original.duration;
    if (linkOnly) {
      const linkPayload:any={id:Number(this.formData.id),patient_id:Number(this.selectedPatient!.P_id),centre:String(this.formData.center),manual_link_only:true};
      const fingerprint=JSON.stringify(linkPayload);
      if (!this.appointmentUpdateRetry||this.appointmentUpdateRetry.fingerprint!==fingerprint) {
        const requestId=typeof crypto!=='undefined'&&'randomUUID' in crypto?crypto.randomUUID():`appointment-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        this.appointmentUpdateRetry={fingerprint,requestId};
      }
      linkPayload.request_id=this.appointmentUpdateRetry.requestId;
      this.appointmentSaving=true;
      this.service.updateEvent(linkPayload).subscribe({
        next:(result:any)=>{
          this.appointmentSaving=false;
          if(Number(result?.success)!==1){this.popup.notify(result?.message||'Le rattachement du rendez-vous a été refusé.','error','Rattachement refusé');return;}
          this.refreshLinkedEvent(Number(this.formData.id), this.selectedPatient);
          this.service.notifyPatientDataChanged();
          this.closeModal();
          this.popup.notify('Rendez-vous rattaché au dossier sans modifier son statut ni ses validations.','success','Rattachement enregistré');
          this.loadEvents();
        },
        error:(error:any)=>{this.appointmentSaving=false;this.popup.notify(error?.error?.message||'Le rattachement du rendez-vous a échoué.','error','Rattachement refusé');}
      });
      return;
    }

    if (!this.isEditMode && !['Pending', 'Confirmed', 'Completed', 'Cancelled'].includes(String(this.formData.status))) {
      this.popup.notify('Veuillez sélectionner un statut valide.', 'error', 'Statut indisponible');
      return;
    }

    if (this.needsAppointmentCorrection) {
      if (!this.appointmentsCorrectEnabled) {
        this.correctionUnavailable();
        return;
      }
      const correction = this.appointmentCorrectionPayload();
      if (!correction) {
        this.popup.notify('Vérifiez le patient, le centre, la date, l’heure, la durée et le statut.', 'error', 'Champs invalides');
        return;
      }
      const requestId = this.correctionRequestId(correction);
      this.appointmentSaving = true;
      this.service.correctAppointment({ ...correction, request_id: requestId }).subscribe({
        next: (result: any) => {
          this.appointmentSaving = false;
          if (Number(result?.success) !== 1 && result?.result !== 'OK') {
            const status = Number(result?.http_status ?? result?.status) || 200;
            this.popup.notify(`HTTP ${status} — ${result?.message || 'Le backend a refusé la correction.'}`, 'error', 'Correction refusée');
            return;
          }
          this.correctionRetry = null;
          this.closeModal();
          this.popup.notify(result?.message || 'Le rendez-vous et les données liées ont été corrigés.', 'success', 'Correction enregistrée');
          this.service.notifyPatientDataChanged();
          this.loadEvents();
        },
        error: (error: any) => {
          this.appointmentSaving = false;
          this.popup.notify(this.appointmentCorrectionError(error), 'error', 'Correction refusée');
        }
      });
      return;
    }

    const eventId = Number(this.formData.id) || 0;
    if (this.isEditMode && this.formData.status === 'Completed') {
      if (!this.isEditMode || !this.sessionValidationEnabled || eventId <= this.sessionCutoverEventId) {
        this.popup.notify('Cette séance ne peut être terminée que par la validation sécurisée autorisée par le serveur.', 'error', 'Validation indisponible');
        return;
      }
      if (changes.details) {
        this.popup.notify('Enregistrez d’abord les changements de patient, centre, date, heure ou durée. Vous pourrez ensuite valider la séance avec le bouton Terminer.', 'error', 'Enregistrement en deux étapes');
        return;
      }
      if (!await this.popup.confirm('Valider cette séance et la déduire une seule fois du traitement du patient ?', 'Terminer le rendez-vous', 'Confirmer')) return;
      this.appointmentSaving = true;
      this.completeAppointmentFromForm(eventId);
      return;
    }

    if (this.isEditMode && this.formData.status === 'Cancelled') {
      if (!this.isEditMode || !this.appointmentCancelEnabled) {
        this.popup.notify('L’annulation nécessite la permission dédiée du serveur.', 'error', 'Annulation indisponible');
        return;
      }
      if (changes.details) {
        this.popup.notify('Enregistrez d’abord les autres changements, puis annulez le rendez-vous séparément.', 'error', 'Enregistrement en deux étapes');
        return;
      }
      if (!await this.popup.confirm('Annuler ce rendez-vous ? Aucune séance ne sera comptabilisée par cette action.', 'Annuler le rendez-vous', 'Confirmer')) return;
      this.appointmentSaving = true;
      this.service.deleteEvent(eventId).subscribe({
        next: () => { this.appointmentSaving = false; this.closeModal(); this.popup.notify('Le rendez-vous a été annulé.', 'success', 'Rendez-vous annulé'); this.loadEvents(); },
        error: (error: any) => { this.appointmentSaving = false; this.popup.notify(error?.error?.message || 'Annulation impossible.', 'error'); }
      });
      return;
    }

    if (!this.isEditMode && this.formData.status === 'Completed' && !this.sessionValidationEnabled) {
      this.popup.notify('La validation de séance n’est pas autorisée.', 'error');
      return;
    }

    if (!this.isEditMode && this.formData.status === 'Cancelled' && !this.appointmentCancelEnabled) {
      this.popup.notify('L’annulation du rendez-vous n’est pas autorisée.', 'error');
      return;
    }

    const payload = this.appointmentPayload();
    if (this.isEditMode) {
      const fingerprint = JSON.stringify(payload);
      if (!this.appointmentUpdateRetry || this.appointmentUpdateRetry.fingerprint !== fingerprint) {
        const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID() : `appointment-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        this.appointmentUpdateRetry = { fingerprint, requestId };
      }
      payload.request_id = this.appointmentUpdateRetry.requestId;
    }

    this.appointmentSaving = true;
    const request = this.isEditMode
  ? this.service.updateEvent(payload)
  : this.service.createEvent(payload);

request.subscribe({
      next: (result: any) => {
        this.appointmentSaving = false;
        if (Number(result?.success) !== 1 && result?.result !== 'OK') {
          this.popup.notify(result?.message || 'Enregistrement impossible.', 'error', 'Erreur');
          return;
        }
        const title = this.isEditMode ? 'Rendez-vous modifié' : 'Rendez-vous ajouté';
        this.service.notifyPatientDataChanged();
        this.closeModal();
        this.popup.notify('Les informations ont \u00e9t\u00e9 enregistr\u00e9es avec succ\u00e8s.', 'success', title);
        this.loadEvents();
      },
      error: (error: any) => {
        this.appointmentSaving = false;
        this.popup.notify(error?.error?.message || 'Enregistrement impossible.', 'error', 'Erreur');
      }
    });
  }

  private appointmentCorrectionError(error: any): string {
    const status = Number(error?.status) || 0;
    let body = error?.error;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { /* Keep the exact plain-text VPS response. */ }
    }
    const message = typeof body?.message === 'string' ? body.message
      : typeof body === 'string' && body.trim() ? body
        : typeof error?.message === 'string' ? error.message : 'Réponse du VPS sans message exploitable.';
    return `HTTP ${status} — ${message}`;
  }

async deleteAppointment(ev?: any): Promise<void> {
  if (!this.appointmentCancelEnabled) {
    this.popup.notify('Cette action sur le rendez-vous n’est pas autorisée.', 'error', 'Action indisponible');
    return;
  }
  const id = ev?.id || this.formData.id;

  if (!id) {
    this.popup.notify('Identifiant de rendez-vous manquant.', 'error');
    return;
  }

  if (await this.popup.confirm('Le rendez-vous sera archiv\u00e9. Les s\u00e9ances effectu\u00e9es resteront conserv\u00e9es.', 'Supprimer le rendez-vous ?', 'Supprimer')) {
    this.service.deleteEvent(id).subscribe({
      next: () => {
        this.popup.notify('Le rendez-vous a bien \u00e9t\u00e9 archiv\u00e9.', 'success', 'Rendez-vous supprim\u00e9');
        this.closeModal();
        this.loadEvents();
      },
      error: (error: any) => this.popup.notify(error?.error?.message || `Annulation impossible (HTTP ${error?.status || 'inconnu'}).`, 'error')
    });
  }
}

async completeAppointment(ev: any): Promise<void> {
  if (!this.sessionValidationEnabled) {
    this.popup.notify('La validation de séance n’est pas autorisée.', 'error', 'Action indisponible');
    return;
  }
  const id = Number(ev?.id);
  if (!Number.isInteger(id) || id < 1 || id <= this.sessionCutoverEventId || ['Completed','Cancelled'].includes(String(ev?.status))) return;
  if (!await this.popup.confirm('Valider cette séance et la déduire une seule fois du pack ?', 'Terminer le rendez-vous', 'Confirmer')) return;
  this.service.completeEvent(id).subscribe({
    next: (result: any) => {
      this.popup.notify(result?.duplicate ? 'Cette séance avait déjà été validée.' : (result?.without_pack ? 'Rendez-vous terminé sans consommation de séance.' : 'Séance validée et rendez-vous terminé.'), 'success');
      this.loadEvents();
    },
    error: (error: any) => this.popup.notify(error?.error?.message || `Validation impossible (HTTP ${error?.status || 'inconnu'}).`, 'error')
  });
}

  getCenterClass(center: string): string {
    return 'badge-' + String(center || 'tunis').toLowerCase();
  }

  getStatusClass(status: string): string {
    const s = String(status || '').toLowerCase();
    if (s === 'pending') return 'badge-pending';
    if (s === 'confirmed') return 'badge-confirmed';
    if (s === 'completed') return 'badge-completed';
    if (s === 'cancelled') return 'badge-cancelled';
    return 'badge-confirmed';
  }

statusLabel(status: string): string {
  switch(status){
    case 'Pending': return 'En attente';
    case 'Confirmed': return 'Confirmé';
    case 'Completed': return 'Terminé';
    case 'Cancelled': return 'Annulé';
    default: return status;
  }
}
  get totalEvents(): number {
    return this.filteredEvents.length;
  }

  get pendingCount(): number {
    return this.filteredEvents.filter((e: any) => e.status === 'Pending').length;
  }

  get confirmedCount(): number {
    return this.filteredEvents.filter((e: any) => e.status === 'Confirmed').length;
  }

  get completedCount(): number {
    return this.filteredEvents.filter((e: any) => e.status === 'Completed').length;
  }

  loadAdmin(): void {
  this.service.getSignladmin(1).subscribe({
    next: (res: any) => {
      const admin = res?.data || {};

      this.logo = admin.logo || '';
      this.photo = admin.img || '';

      console.log('LOGO=', this.logo);
      console.log('PHOTO=', this.photo);
    }
  });
}
}
