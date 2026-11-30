import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';

type PeriodFilter = 'today' | 'week' | 'month' | 'custom';
type CenterFilter = '' | 'Tunis' | 'Sousse' | 'Sfax';
type RdvStatus = string;

interface TopPatient {
  rank: number;
  initials: string;
  name: string;
  center: string;
  sessions: number;
  amount: number;
  color: string;
}

@Component({
  selector: 'app-admin',
  templateUrl: './admin.component.html',
  styleUrls: ['./admin.component.css']
})
export class AdminComponent implements OnInit, OnDestroy {
  dashboardAvailable = false;
  patients: any[] = [];
  patientsTotal: number | null = null;
  patientsByCentre: Record<string, number> = {};
  patientSessionsDone: number | null = null;
  patientSessionsPlanned: number | null = null;
  validatedSessionsCount: number | null = null;
  validatedSessionsByCentre: Array<{ centre: CenterFilter; count: number }> | null = null;
  validatedSessionsByDay: Array<{ date: string; count: number }> | null = null;
  activePatientsByCentre: Record<string, number> | null = null;
  activePatientsMetricAvailable = false;
  periodEvents: any[] | null = null;
  recettes: any[] = [];
  depenses: any[] = [];
  events: any[] = [];
  eventsAvailable = false;
  eventStatusesAvailable = false;
  eventMetrics: any = null;
  todayEventMetrics: any = null;
  financialMetrics: any = null;
  moduleMetrics: any = null;
  factures: any[] = [];
  alerts: any[] = [];
  financialAvailable = false;
  dashboardPacks: any[] = [];
  dashboardLegacyBalances: any[] = [];
  dashboardPacksAvailable = false;

  logo = '';
  photo = '';

  am = 0;
  alertsCount = 0;

  unpaidFacturesCount: number | null = null;
  pendingTodayRdvCount: number | null = null;
  newPatientsCount: number | null = null;
  todayAppointmentsCount: number | null = null;
marketingAlertsCount = 0;
  selectedPeriod: PeriodFilter = 'today';
  activityMetric: 'appointments' | 'sessions' = 'appointments';
  selectedCenter: CenterFilter = '';
 currentYear = new Date().getFullYear();

selectedYear = this.currentYear;

years: number[] = [];
  selectedMonthIndex = new Date().getMonth();
selectedWeekDate = this.todayISO();
  customStart = this.todayISO();
  customEnd = this.todayISO();
  showCustomDates = false;
  showAlertBanner = true;

  months = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

  constructor(
    private appcomponent: AppComponent,
    private service: ServiceService,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService
  ) {}

  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;
  private dashboardRequest?: Subscription;
  private packDashboardRequest?: Subscription;
  private activityRequest?: Subscription;
  private financeRefreshSubscription?: Subscription;

  onApiAuthenticated(): void { this.loadAll(); }
  onApiLoggedOut(): void { this.useEmptyData(); }

  ngOnInit(): void {
    this.authSubscription = this.authState.user$.subscribe(user => {
      if (user) { this.loadAdminInfo(); this.loadAll(); }
      else this.useEmptyData();
    });
    this.financeRefreshSubscription = this.service.financeRefresh$.subscribe(() => { if (this.authState.currentUser) this.loadAll(); });
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      const changed = this.selectedCenter !== center;
      this.selectedCenter = center;
      if (changed && this.authState.currentUser) this.loadAll();
    });
for (let year = this.currentYear; year >= 2022; year--) {
  this.years.push(year);
}

    
  }

  loadAll(): void {
    this.dashboardRequest?.unsubscribe();
    this.packDashboardRequest?.unsubscribe();
    this.activityRequest?.unsubscribe();
    this.dashboardAvailable = false;
    this.eventsAvailable = false;
    this.eventStatusesAvailable = false;
    this.eventMetrics = null;
    this.todayEventMetrics = null;
    this.financialAvailable = false;
    this.financialMetrics = null;
    this.validatedSessionsCount = null;
    this.validatedSessionsByCentre = null;
    this.validatedSessionsByDay = null;
    this.activePatientsByCentre = null;
    this.activePatientsMetricAvailable = false;
    this.newPatientsCount = null;
    this.todayAppointmentsCount = null;
    this.dashboardPacksAvailable = false;
    this.dashboardPacks = [];
    this.dashboardLegacyBalances = [];
    this.periodEvents = null;
    const isWeek = this.selectedPeriod === 'week';
    const requestedPeriod = isWeek ? 'custom' : this.selectedPeriod;
    const requestFrom = isWeek ? this.weekStartISO() : (this.selectedPeriod === 'custom' ? this.customStart : undefined);
    const requestTo = isWeek ? this.todayISO() : (this.selectedPeriod === 'custom' ? this.customEnd : undefined);
    this.dashboardRequest = this.service.getAdminDashboard({
      period: requestedPeriod,
      year: this.selectedYear,
      dateFrom: requestFrom,
      dateTo: requestTo
    }).subscribe({
      next: (res: any) => {
        if (!res || Number(res.success) !== 1) {
          this.useEmptyData();
          return;
        }

        this.dashboardAvailable = true;
        this.patients = res.patients || [];
        this.patientsTotal = res.patients_total === null || res.patients_total === undefined ? null : Number(res.patients_total);
        this.patientsByCentre = {};
        (res.patients_by_centre || []).forEach((row: any) => {
          if (row?.centre && row.total !== null && row.total !== undefined && Number.isFinite(Number(row.total))) {
            this.patientsByCentre[String(row.centre)] = Number(row.total);
          }
        });
        this.patientSessionsDone = res.patient_session_totals?.done === null || res.patient_session_totals?.done === undefined ? null : Number(res.patient_session_totals.done);
        this.patientSessionsPlanned = res.patient_session_totals?.planned === null || res.patient_session_totals?.planned === undefined ? null : Number(res.patient_session_totals.planned);
        this.validatedSessionsCount = res.validated_sessions?.available === true && res.validated_sessions?.count !== null && res.validated_sessions?.count !== undefined ? Number(res.validated_sessions.count) : null;
        const validatedByCentre = res.validated_sessions_by_centre ?? res.validated_sessions?.by_centre;
        const validatedRows = Array.isArray(validatedByCentre) ? validatedByCentre
          : validatedByCentre && typeof validatedByCentre === 'object'
            ? Object.keys(validatedByCentre).map(centre => ({ centre, count: validatedByCentre[centre] })) : null;
        this.validatedSessionsByCentre = validatedRows
          ? validatedRows.flatMap((row: any) => {
              const centre = String(row?.centre || row?.center || '') as CenterFilter;
              const count = row?.count ?? row?.sessions ?? row?.total;
              return ['Tunis', 'Sousse', 'Sfax'].includes(centre) && count !== null && count !== undefined
                ? [{ centre, count: Number(count) }] : [];
            }) : null;
        this.validatedSessionsByDay = Array.isArray(res.validated_sessions_by_day)
          ? res.validated_sessions_by_day.flatMap((row: any) => {
              const date = String(row?.date || row?.session_day || '');
              const count = row?.count ?? row?.total;
              return /^\d{4}-\d{2}-\d{2}$/.test(date) && count !== null && count !== undefined
                ? [{ date, count: Number(count) }] : [];
            }) : null;
        this.activePatientsMetricAvailable = Object.prototype.hasOwnProperty.call(res, 'active_patients_by_centre');
        this.activePatientsByCentre = this.dashboardCentreCountMap(res.active_patients_by_centre);
        this.recettes = (res.recettes || []).map((r: any) => this.normalizeRecette(r));
        this.depenses = (res.depenses || []).map((d: any) => this.normalizeDepense(d));
        this.events = res.events || [];
        this.eventMetrics = res.event_metrics || null;
        this.todayEventMetrics = res.today_event_metrics || null;
        this.eventsAvailable = res.event_metrics?.available === true;
        this.eventStatusesAvailable = res.event_metrics?.status_available === true;
        this.factures = res.factures || [];
        this.financialAvailable = res.financial_available === true;
        this.financialMetrics = res.financial_metrics || null;
        this.moduleMetrics = res.module_metrics || null;
        this.alerts = res.alerts || [];
        this.loadPeriodActivity();

        this.unpaidFacturesCount = res.unpaid_factures_count === null || res.unpaid_factures_count === undefined
          ? null : Number(res.unpaid_factures_count);
        this.pendingTodayRdvCount = res.pending_rdv_today_count === null || res.pending_rdv_today_count === undefined ? null : Number(res.pending_rdv_today_count);
        const periodNewPatients = res.new_patients_period_count ?? res.period_new_patients_count;
        const todayRange = this.selectedPeriod === 'today'
          || (this.selectedPeriod === 'custom' && this.customStart === this.todayISO() && this.customEnd === this.todayISO());
        const newPatientsValue = periodNewPatients ?? (todayRange ? res.new_patients_count : null);
        this.newPatientsCount = newPatientsValue === null || newPatientsValue === undefined ? null : Number(newPatientsValue);
        this.todayAppointmentsCount = res.today_event_metrics?.available === true && res.today_event_metrics?.count !== null
          ? Number(res.today_event_metrics.count) : null;
        this.alertsCount = Number(res.alerts_count || this.alerts.length || 0);
        this.marketingAlertsCount = res.marketing_alerts?.available === true && res.marketing_alerts?.count != null
          ? Number(res.marketing_alerts.count) : 0;

this.am =
  (this.totalAppointments ?? 0) +
  (this.newPatientsCount ?? 0) +
  this.marketingAlertsCount +
  (this.unpaidFacturesCount ?? 0);
        this.showAlertBanner = true;
        this.loadDashboardPacks();
      },
      error: (err: any) => {
        console.error('DASHBOARD ERROR:', err);
        this.useEmptyData();
      }
    });
  }

  useEmptyData(): void {
    this.dashboardRequest?.unsubscribe();
    this.packDashboardRequest?.unsubscribe();
    this.activityRequest?.unsubscribe();
    this.dashboardAvailable = false;
    this.patients = [];
    this.patientsTotal = null;
    this.patientsByCentre = {};
    this.patientSessionsDone = null;
    this.patientSessionsPlanned = null;
    this.validatedSessionsCount = null;
    this.validatedSessionsByCentre = null;
    this.validatedSessionsByDay = null;
    this.activePatientsByCentre = null;
    this.activePatientsMetricAvailable = false;
    this.recettes = [];
    this.depenses = [];
    this.events = [];
    this.eventMetrics = null;
    this.todayEventMetrics = null;
    this.financialMetrics = null;
    this.moduleMetrics = null;
    this.eventsAvailable = false;
    this.eventStatusesAvailable = false;
    this.factures = [];
    this.financialAvailable = false;
    this.dashboardPacks = [];
    this.dashboardLegacyBalances = [];
    this.periodEvents = null;
    this.dashboardPacksAvailable = false;
    this.unpaidFacturesCount = null;
    this.newPatientsCount = null;
    this.pendingTodayRdvCount = null;
    this.todayAppointmentsCount = null;
    this.alerts = [];
    this.am = 0;
    this.showAlertBanner = true;
  }

  todayISO(): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const value = (type: string) => parts.find(part => part.type === type)?.value || '';
    return `${value('year')}-${value('month')}-${value('day')}`;
  }

  private dashboardDate(value: any): Date {
    const raw = String(value || '').trim();
    if (!raw) return new Date(Number.NaN);
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
      return new Date(`${raw.replace(' ', 'T')}+01:00`);
    }
    return new Date(raw);
  }

  isToday(dateValue: any): boolean {
    if (!dateValue) return false;
    const d = new Date(dateValue);
    if (isNaN(d.getTime())) return false;

    const today = new Date();
    return d.getFullYear() === today.getFullYear()
      && d.getMonth() === today.getMonth()
      && d.getDate() === today.getDate();
  }

  normalizeRecette(r: any): any {
    const amount = this.toNumber(
      r.recette ?? r.Recette ?? r.amount ?? r.montant ?? r.total ?? r.prix ?? 0
    );

    return {
      ...r,
      amount,
      date: r.date || r.Date || r.created_at || '',
      region: r.region || r.Region || r.centre || r.center || 'Non renseigné'
    };
  }

  normalizeDepense(d: any): any {
    return {
      ...d,
      amount: this.toNumber(d.depense ?? d.Depense ?? d.amount ?? d.montant ?? d.total ?? 0),
      date: d.date || d.Date || d.created_at || '',
      region: d.region || d.Region || d.centre || d.center || 'Non renseigné'
    };
  }

  toNumber(value: any): number {
    const n = Number(String(value ?? 0).replace(',', '.').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  formatMoney(value: any): string {
    const n = this.toNumber(value);
    return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);
  }

  formatDashboardMoney(value: number | null): string { return value === null ? 'Indisponible' : this.formatMoney(value); }

  private dashboardCentreCountMap(rows: any): Record<string, number> | null {
    if (!Array.isArray(rows)) return null;
    const result: Record<string, number> = {};
    rows.forEach((row: any) => {
      const centre = String(row?.centre || row?.center || '');
      const count = row?.count ?? row?.total;
      if (['Tunis', 'Sousse', 'Sfax'].includes(centre) && count !== null && count !== undefined && Number.isFinite(Number(count))) {
        result[centre] = Number(count);
      }
    });
    return result;
  }

  moduleCount(key: string, field = 'count'): string {
    const metric = this.moduleMetrics?.[key];
    const value = metric?.[field];
    return metric?.available === true && value !== null && value !== undefined
      ? new Intl.NumberFormat('fr-FR').format(Number(value)) : 'Indisponible';
  }

  packStatusCount(status: string): string {
    const metric = this.moduleMetrics?.packs;
    const value = metric?.by_status?.[status];
    return metric?.available === true && value !== null && value !== undefined
      ? new Intl.NumberFormat('fr-FR').format(Number(value)) : 'Indisponible';
  }

  private get currentDashboardTreatments(): any[] {
    if (!this.dashboardPacksAvailable) return [];
    const latest = new Map<number, any>();
    [...this.dashboardPacks].sort((a: any, b: any) => Number(b.pack_id || 0) - Number(a.pack_id || 0)).forEach((row: any) => {
      const patientId = Number(row.patient_id);
      if (patientId > 0 && !latest.has(patientId) && this.canonicalText(row.status) !== 'historique') latest.set(patientId, row);
    });
    return [...latest.values()];
  }

  private get eligibleLegacyBalances(): any[] {
    const modernPatientIds = new Set(this.currentDashboardTreatments.map(row => Number(row.patient_id)));
    return this.dashboardLegacyBalances.filter(row => !modernPatientIds.has(Number(row.patient_id)));
  }

  get activePatientsValue(): string {
    if (this.activePatientsMetricAvailable) {
      if (!this.activePatientsByCentre) return 'Indisponible';
      const centres = this.selectedCenter ? [this.selectedCenter] : ['Tunis', 'Sousse', 'Sfax'];
      if (centres.some(centre => !Object.prototype.hasOwnProperty.call(this.activePatientsByCentre, centre))) return 'Indisponible';
      return new Intl.NumberFormat('fr-FR').format(centres.reduce((sum, centre) => sum + this.activePatientsByCentre![centre], 0));
    }
    if (!this.dashboardPacksAvailable) return 'Indisponible';
    const ids = new Set<number>();
    this.currentDashboardTreatments.forEach(row => {
      if (this.canonicalText(row.status) === 'en cours' && Number(row.remaining_sessions) > 0) ids.add(Number(row.patient_id));
    });
    this.eligibleLegacyBalances.forEach(row => { if (Number(row.remaining_sessions) > 0) ids.add(Number(row.patient_id)); });
    return new Intl.NumberFormat('fr-FR').format(ids.size);
  }

  get activePacksValue(): string {
    if (!this.dashboardPacksAvailable) return 'Indisponible';
    const count = this.currentDashboardTreatments.filter(row => row.treatment_type === 'pack'
      && this.canonicalText(row.status) === 'en cours' && Number(row.remaining_sessions) > 0).length;
    return new Intl.NumberFormat('fr-FR').format(count);
  }

  private soonPackRows(kind: 'low' | 'expiring'): any[] | null {
    if (!this.dashboardPacksAvailable) return null;
    const today = this.todayISO();
    const limitDate = new Date(`${today}T12:00:00Z`);
    limitDate.setUTCDate(limitDate.getUTCDate() + 30);
    const limit = limitDate.toISOString().slice(0, 10);
    return this.currentDashboardTreatments.filter(row => {
      if (row.treatment_type !== 'pack' || this.canonicalText(row.status) !== 'en cours') return false;
      if (kind === 'low') return Number(row.remaining_sessions) > 0 && Number(row.remaining_sessions) <= 2;
      const expires = String(row.valid_until || '').slice(0, 10);
      return !!expires && expires >= today && expires <= limit;
    });
  }

  private canonicalText(value: any): string {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').trim();
  }

  alertValue(key: 'overdue' | 'low-packs' | 'expiring-packs' | 'unpaid' | 'follow-up' | 'pending-payments'): string {
    if (key === 'overdue') {
      if (!this.eventsAvailable || !this.eventStatusesAvailable) return 'Indisponible';
      return String(this.todayEvents.filter(row => String(row.status || '').toLocaleLowerCase() === 'pending' && this.dashboardDate(row.start).getTime() < Date.now()).length);
    }
    if (key === 'low-packs' || key === 'expiring-packs') {
      const rows = this.soonPackRows(key === 'low-packs' ? 'low' : 'expiring');
      return rows === null ? 'Indisponible' : String(rows.length);
    }
    if (key === 'unpaid') return this.unpaidFacturesCount === null ? 'Indisponible' : String(this.unpaidFacturesCount);
    if (key === 'follow-up') {
      if (!this.dashboardPacksAvailable) return 'Indisponible';
      const current = this.currentDashboardTreatments.filter(row => Number(row.remaining_sessions) > 0 && !row.next_appointment_at).length;
      const legacy = this.eligibleLegacyBalances.filter(row => Number(row.remaining_sessions) > 0 && !row.next_appointment_at).length;
      return String(current + legacy);
    }
    return this.ledgerFinancePendingCount();
  }

  get priorityAlertCount(): number {
    return ['low-packs', 'expiring-packs', 'income', 'expenses', 'new-patients']
      .map(key => this.priorityAlertValue(key as 'low-packs' | 'expiring-packs' | 'income' | 'expenses' | 'new-patients'))
      .filter(value => value !== 'Indisponible' && this.toNumber(value) > 0).length;
  }

  priorityAlertValue(key: 'low-packs' | 'expiring-packs' | 'income' | 'expenses' | 'new-patients'): string {
    if (key === 'low-packs' || key === 'expiring-packs') return this.alertValue(key);
    if (key === 'income' || key === 'expenses') {
      if (!this.financialAvailable) return 'Indisponible';
      const amount = key === 'income' ? this.totalRecettes : this.totalDepenses;
      return amount === null ? 'Indisponible' : this.formatMoney(amount);
    }

    if (this.newPatientsCount === null) return 'Indisponible';
    return new Intl.NumberFormat('fr-FR').format(this.newPatientsCount);
  }

  get sessionCenterRows(): Array<{ name: CenterFilter; value: number; color: string }> | null {
    if (!this.validatedSessionsByCentre) return null;
    const centers: Array<{ name: CenterFilter; value: number; color: string }> = [
      { name: 'Tunis', value: 0, color: '#12A7A0' },
      { name: 'Sfax', value: 0, color: '#3478D4' },
      { name: 'Sousse', value: 0, color: '#8157C7' }
    ];
    const totals = new Map(this.validatedSessionsByCentre.map(row => [row.centre, row.count]));
    const scopedCentres = this.selectedCenter ? centers.filter(item => item.name === this.selectedCenter) : centers;
    if (scopedCentres.some(item => !totals.has(item.name))) return null;
    return scopedCentres.map(item => ({ ...item, value: totals.get(item.name) ?? 0 }));
  }

  get sessionCenterTotal(): number { return (this.sessionCenterRows || []).reduce((sum, item) => sum + item.value, 0); }

  get sessionBarMax(): number {
    const max = Math.max(...(this.sessionCenterRows || []).map(item => item.value), 1);
    return Math.ceil(max / 100) * 100;
  }

  centerPercent(value: number): string {
    if (!this.sessionCenterTotal) return '0';
    return ((value / this.sessionCenterTotal) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  }

  get sessionDonutStyle(): string {
    if (!this.sessionCenterRows || this.sessionCenterTotal === 0) return 'conic-gradient(#e6edf2 0deg 360deg)';
    let end = 0;
    const slices = this.sessionCenterRows.map(item => {
      const start = end;
      end += (item.value / this.sessionCenterTotal) * 360;
      return `${item.color} ${start}deg ${end}deg`;
    });
    return `conic-gradient(${slices.join(', ')})`;
  }

  get activityBuckets(): Array<{ label: string; value: number }> {
    if (this.activityMetric === 'sessions') return this.sessionActivityBuckets;
    if (!this.periodEvents) return [];
    if (this.selectedPeriod === 'today') return [8, 10, 12, 14, 16, 18, 20].map(hour => ({
      label: `${String(hour).padStart(2, '0')}h`,
      value: this.periodEvents!.filter(event => {
        const date = this.dashboardDate(event.start);
        return !Number.isNaN(date.getTime()) && date.getHours() >= hour && date.getHours() < hour + 2;
      }).length
    }));

    const range = this.activityDateRange();
    if (!range) return [];
    const dayCount = Math.max(1, Math.round((Date.parse(`${range.end}T00:00:00Z`) - Date.parse(`${range.start}T00:00:00Z`)) / 86400000));
    const bucketCount = Math.min(7, dayCount);
    return Array.from({ length: bucketCount }, (_, index) => {
      const fromOffset = Math.floor(index * dayCount / bucketCount);
      const toOffset = Math.floor((index + 1) * dayCount / bucketCount);
      const from = this.addDaysISO(range.start, fromOffset);
      const to = this.addDaysISO(range.start, Math.max(fromOffset + 1, toOffset));
      return {
        label: from.slice(5).replace('-', '/'),
        value: this.periodEvents!.filter(event => {
          const day = String(event.start || '').slice(0, 10);
          return day >= from && day < to;
        }).length
      };
    });
  }

  get activityChartAvailable(): boolean {
    return this.activityMetric === 'sessions' ? this.validatedSessionsByDay !== null : this.periodEvents !== null;
  }

  get activityGranularityLabel(): string {
    if (this.activityMetric === 'sessions') return 'Séances validées par jour';
    return this.selectedPeriod === 'today' ? 'Rendez-vous par tranche horaire' : 'Rendez-vous par jour';
  }

  get activityChartAriaLabel(): string {
    return `${this.activityGranularityLabel} · ${this.filterLabel}`;
  }

  get activityLinePoints(): string {
    const max = this.activityMaxValue;
    const values = this.activityBuckets.map(point => point.value);
    return values.map((value, index) => `${this.activityX(index)},${112 - (value / max) * 84}`).join(' ');
  }

  activityX(index: number): number {
    const count = this.activityBuckets.length;
    return count < 2 ? 220 : 16 + index * (408 / (count - 1));
  }

  get activityMaxValue(): number { return Math.max(...this.activityBuckets.map(point => point.value), 1); }

  get sessionActivityBuckets(): Array<{ label: string; value: number }> {
    if (!this.validatedSessionsByDay) return [];
    const range = this.activityDateRange();
    if (!range) return [];
    const dayCount = Math.max(1, Math.round((Date.parse(`${range.end}T00:00:00Z`) - Date.parse(`${range.start}T00:00:00Z`)) / 86400000));
    const bucketCount = Math.min(7, dayCount);
    return Array.from({ length: bucketCount }, (_, index) => {
      const fromOffset = Math.floor(index * dayCount / bucketCount);
      const toOffset = Math.floor((index + 1) * dayCount / bucketCount);
      const from = this.addDaysISO(range.start, fromOffset);
      const to = this.addDaysISO(range.start, Math.max(fromOffset + 1, toOffset));
      const value = this.validatedSessionsByDay!.filter(row => row.date >= from && row.date < to)
        .reduce((sum, row) => sum + row.count, 0);
      return { label: from.slice(5).replace('-', '/'), value };
    });
  }

  setActivityMetric(metric: 'appointments' | 'sessions'): void { this.activityMetric = metric; }

  get dashboardPackSummary(): { active: number; depleted: number; expired: number; total: number } | null {
    if (!this.dashboardPacksAvailable) return null;
    const rows = this.currentDashboardTreatments.filter(row => row.treatment_type === 'pack');
    const active = rows.filter(row => String(row.status || '').toLocaleLowerCase('fr') === 'en cours' && Number(row.remaining_sessions) > 0).length;
    const depleted = rows.filter(row => this.canonicalText(row.status).includes('puis')).length;
    const expired = rows.filter(row => this.canonicalText(row.status) === 'expire').length;
    return { active, depleted, expired, total: rows.length };
  }

  packPercent(kind: 'active' | 'depleted' | 'expired'): string {
    const summary = this.dashboardPackSummary;
    if (!summary || !summary.total) return '0';
    return ((summary[kind] / summary.total) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  }

  get packDonutStyle(): string {
    const summary = this.dashboardPackSummary;
    if (!summary || !summary.total) return 'conic-gradient(#e6edf2 0deg 360deg)';
    const activeEnd = summary.active / summary.total * 360;
    const depletedEnd = activeEnd + summary.depleted / summary.total * 360;
    return `conic-gradient(#12a7a0 0deg ${activeEnd}deg, #e0a13a ${activeEnd}deg ${depletedEnd}deg, #c7757d ${depletedEnd}deg 360deg)`;
  }

  get upcomingAppointments(): any[] {
    const now = Date.now();
    return this.todayEvents.filter(event => this.dashboardDate(event.start).getTime() >= now).slice(0, 5);
  }

  get recentCompletedAppointments(): any[] {
    if (!this.eventStatusesAvailable) return [];
    const now = Date.now();
    return this.todayEvents.filter(event => String(event.status || '').toLocaleLowerCase() === 'completed' && this.dashboardDate(event.start).getTime() <= now).slice(-5).reverse();
  }

  formatAppointmentTime(value: string): string {
    const date = this.dashboardDate(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tunis' });
  }

  moduleMoney(key: string, field: string): string {
    const metric = this.moduleMetrics?.[key];
    const value = metric?.[field];
    return metric?.available === true && value !== null && value !== undefined ? this.formatMoney(value) : 'Indisponible';
  }

  transferIncomingAmount(): string {
    const metric = this.moduleMetrics?.transfers;
    const amount = metric?.confirmed_amounts?.incoming;
    return metric?.available === true && amount !== null && amount !== undefined
      ? this.formatMoney(amount) : 'Indisponible';
  }

  ledgerFinanceAmount(kind: 'receipts_confirmed' | 'expenses_confirmed'): string {
    const ledger = this.financialMetrics?.finance_ledger;
    const amount = ledger?.period?.[kind];
    return ledger?.available === true && amount !== null && amount !== undefined ? this.formatMoney(amount) : 'Indisponible';
  }

  ledgerFinancePendingCount(): string {
    const ledger = this.financialMetrics?.finance_ledger;
    const count = ledger?.period?.pending_count;
    return ledger?.available === true && count !== null && count !== undefined ? new Intl.NumberFormat('fr-FR').format(Number(count)) : 'Indisponible';
  }

  formatHeaderDate(): string {
    return new Date().toLocaleDateString('fr-FR', {
      timeZone: 'Africa/Tunis',
      weekday: 'short',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  get todayAgendaLabel(): string {
    return new Date().toLocaleDateString('fr-FR', {
      timeZone: 'Africa/Tunis',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  setPeriod(period: PeriodFilter): void {
    this.selectedPeriod = period;
    this.showCustomDates = period === 'custom';
    if (period !== 'custom' && this.authState.currentUser) this.loadAll();
  }

  toggleCustomPeriod(): void {
    this.selectedPeriod = 'custom';
    this.showCustomDates = !this.showCustomDates;
  }

  applyCustomPeriod(): void {
    if (!this.customStart || !this.customEnd || this.customEnd < this.customStart) return;
    this.selectedPeriod = 'custom';
    this.showCustomDates = false;
    if (this.authState.currentUser) this.loadAll();
  }

  setCenter(center: CenterFilter): void {
    this.selectedCenter = this.centerContext.setSelectedCentre(center);
  }

  ngOnDestroy(): void { this.dashboardRequest?.unsubscribe(); this.packDashboardRequest?.unsubscribe(); this.activityRequest?.unsubscribe(); this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); this.financeRefreshSubscription?.unsubscribe(); }

  private weekStartISO(): string {
    const date = new Date(`${this.todayISO()}T12:00:00Z`);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - daysSinceMonday);
    return date.toISOString().slice(0, 10);
  }

  private addDaysISO(value: string, days: number): string {
    const date = new Date(`${value}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  private activityDateRange(): { start: string; end: string } | null {
    const today = this.todayISO();
    if (this.selectedPeriod === 'today') return { start: today, end: this.addDaysISO(today, 1) };
    if (this.selectedPeriod === 'week') return { start: this.weekStartISO(), end: this.addDaysISO(today, 1) };
    if (this.selectedPeriod === 'month') {
      const start = `${today.slice(0, 7)}-01`;
      const date = new Date(`${start}T12:00:00Z`);
      date.setUTCMonth(date.getUTCMonth() + 1);
      return { start, end: date.toISOString().slice(0, 10) };
    }
    if (!this.customStart || !this.customEnd || this.customEnd < this.customStart) return null;
    return { start: this.customStart, end: this.addDaysISO(this.customEnd, 1) };
  }

  private loadPeriodActivity(): void {
    this.activityRequest?.unsubscribe();
    this.periodEvents = null;
    const range = this.activityDateRange();
    if (!range) return;
    const start = { toString: () => `${range.start}T00:00:00` } as any;
    const end = { toString: () => `${range.end}T00:00:00` } as any;
    this.activityRequest = this.service.getEvents(start, end).subscribe({
      next: (rows: any) => {
        const events = Array.isArray(rows) ? rows : Array.isArray(rows?.data) ? rows.data : null;
        this.periodEvents = events;
      },
      error: () => { this.periodEvents = null; }
    });
  }

  private loadDashboardPacks(): void {
    this.packDashboardRequest?.unsubscribe();
    this.dashboardPacksAvailable = false;
    this.dashboardPacks = [];
    this.packDashboardRequest = this.service.getPatientPacks(undefined, this.selectedCenter || undefined, { treatment_type: 'all' }).subscribe({
      next: (response: any) => {
        if (Number(response?.success) !== 1 || !Array.isArray(response?.data)) return;
        this.dashboardPacks = response.data;
        this.dashboardLegacyBalances = Array.isArray(response?.legacy_balances) ? response.legacy_balances : [];
        this.dashboardPacksAvailable = true;
      },
      error: () => { this.dashboardPacks = []; this.dashboardLegacyBalances = []; this.dashboardPacksAvailable = false; }
    });
  }

  closeAlerts(): void {
    this.showAlertBanner = false;
  }

  isSamePeriod(dateStr: string): boolean {
    if (!dateStr) return true;

    const d = new Date(dateStr);
    const today = new Date();
    if (Number.isNaN(d.getTime())) return true;

    const day1 = d.toISOString().split('T')[0];
    const day2 = today.toISOString().split('T')[0];

    if (this.selectedPeriod === 'today') return day1 === day2;
    if (this.selectedPeriod === 'week') return day1 >= this.weekStartISO() && day1 <= this.todayISO();
    if (this.selectedPeriod === 'month') return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();

    if (this.selectedPeriod === 'custom') {
      if (!this.customStart || !this.customEnd) return true;
      const start = new Date(this.customStart);
      const end = new Date(this.customEnd);
      end.setHours(23, 59, 59, 999);
      return d >= start && d <= end;
    }

    return true;
  }

  eventCenter(event: any): string {
    const mapped = String(event?.center || event?.centre || '').trim();
    if (['Tunis', 'Sousse', 'Sfax'].includes(mapped)) return mapped;
    return '';
  }

  eventStatus(e: any): RdvStatus {
    const status = String(e.status || '').toLowerCase();
    if (status === 'confirmed') return 'Confirmé';
    if (status === 'completed') return 'Terminé';
    if (status === 'cancelled') return 'Annulé';
    if (status === 'pending') return 'En attente';
    return 'Indisponible';
  }

  patientNameFromEvent(e: any): string {
    const text = String(e.text || '').trim();
    const parts = text.split(':');
    let name = parts[1]?.trim() || text;

    if (['Tunis', 'Sousse', 'Sfax'].includes(name)) {
      const phone = String(e.patient_phone || '').trim();
      const p = this.patients.find((x: any) => String(x.P_tel || '').trim() === phone);
      if (p) name = `${p.P_nom || ''} ${p.P_prenom || ''}`.trim();
    }

    return name || 'Patient';
  }

  patientSessionsByName(name: string): number {
    const cleanName = String(name || '').toLowerCase().trim();

    const found = this.patients.find((p: any) => {
      const fullName1 = `${p.P_nom || ''} ${p.P_prenom || ''}`.toLowerCase().trim();
      const fullName2 = `${p.P_prenom || ''} ${p.P_nom || ''}`.toLowerCase().trim();

      return fullName1.includes(cleanName)
        || fullName2.includes(cleanName)
        || cleanName.includes(fullName1)
        || cleanName.includes(fullName2);
    });

    return this.toNumber(found?.P_nbs || found?.seances_prevues || 0);
  }

  patientSessionsByEvent(e: any): number {
    const phone = String(e.patient_phone || '').trim();
    const byPhone = this.patients.find((p: any) => String(p.P_tel || '').trim() === phone);

    if (byPhone) return this.toNumber(byPhone.P_nbs || 0);

    return this.patientSessionsByName(this.patientNameFromEvent(e)) || this.toNumber(e.seances_prevues || 0);
  }

  rowCenter(row: any): string {
    return row.region || row.Region || row.P_region || row.center || row.centre || this.eventCenter(row) || '';
  }

  centerMatch(row: any): boolean {
    return !this.selectedCenter || this.rowCenter(row) === this.selectedCenter;
  }

  get filteredPatients(): any[] {
    return this.patients.filter((p: any) => this.centerMatch(p));
  }

  get filteredRecettes(): any[] {
    return this.recettes.filter((r: any) => this.centerMatch(r) && this.isSamePeriod(r.date));
  }

  get filteredDepenses(): any[] {
    return this.depenses.filter((d: any) => this.centerMatch(d) && this.isSamePeriod(d.date));
  }

  get todayEvents(): any[] {
    const today = this.todayISO();

    return this.events
      .filter((e: any) => {
        const sameDay = String(e.start || '').startsWith(today);
        const sameCenter = !this.selectedCenter || this.eventCenter(e) === this.selectedCenter;
        return sameDay && sameCenter;
      })
      .sort((a: any, b: any) => this.dashboardDate(a.start).getTime() - this.dashboardDate(b.start).getTime());
  }

  get filteredAgenda(): any[] {
    return this.todayEvents.map((e: any) => {
      const date = this.dashboardDate(e.start);
      const patientName = this.patientNameFromEvent(e);
      const faites = this.toNumber(e.seances_faites || 0);
      const prevues = this.patientSessionsByEvent(e);

      return {
        time: date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
        patient: patientName,
        center: this.eventCenter(e),
        detail: `${faites}/${prevues} séances`,
        status: this.eventStatus(e)
      };
    });
  }

  get totalPatients(): number | null {
    return this.patientsTotal;
  }

  get totalAppointments(): number | null {
    return this.eventMetrics?.available === true && this.eventMetrics?.count !== null && this.eventMetrics?.count !== undefined
      ? Number(this.eventMetrics.count) : null;
  }

  get lifetimeAppointmentsLabel(): string {
    return this.eventMetrics?.lifetime_available === true && this.eventMetrics?.lifetime_count != null
      ? new Intl.NumberFormat('fr-FR').format(Number(this.eventMetrics.lifetime_count))
      : 'Indisponible';
  }

  get totalRecettes(): number | null {
    return this.confirmedFinancialAmount('recettes');
  }

  get totalDepenses(): number | null {
    return this.confirmedFinancialAmount('depenses');
  }

  private confirmedFinancialAmount(kind: 'recettes' | 'depenses'): number | null {
    if (!this.financialAvailable) return null;
    const amount = this.financialMetrics?.payment_totals?.period?.[kind]?.confirmed_amount;
    return amount === null || amount === undefined || !Number.isFinite(Number(amount)) ? null : Number(amount);
  }

  historicalFinanceLabel(kind: 'recettes' | 'depenses'): string {
    const historical = this.financialMetrics?.historical;
    if (historical?.available !== true) return 'Indisponible';
    const amount = this.formatMoney(historical[kind]);
    const count = Number(historical[kind === 'recettes' ? 'recette_count' : 'depense_count']);
    return `${amount} DT · ${new Intl.NumberFormat('fr-FR').format(count)} lignes`;
  }

  get todayRevenue(): number {
    const totals = this.financialMetrics?.payment_totals?.today?.recettes;
    return Number(totals?.active_amount ?? this.financialMetrics?.today?.recettes ?? 0);
  }

  get todayExpense(): number {
    const totals = this.financialMetrics?.payment_totals?.today?.depenses;
    return Number(totals?.active_amount ?? this.financialMetrics?.today?.depenses ?? 0);
  }

  get netProfit(): number | null {
    return this.totalRecettes === null || this.totalDepenses === null ? null : this.totalRecettes - this.totalDepenses;
  }

  get totalSessions(): number | null {
    return this.validatedSessionsCount;
  }

  get confirmedCount(): number | null {
    return this.eventStatusesAvailable && this.eventMetrics?.statuses?.confirmed != null ? Number(this.eventMetrics.statuses.confirmed) : null;
  }

  get pendingCount(): number | null {
    return this.eventStatusesAvailable && this.eventMetrics?.statuses?.pending != null ? Number(this.eventMetrics.statuses.pending) : null;
  }

  get doneCount(): number | null {
    return this.eventStatusesAvailable && this.eventMetrics?.statuses?.completed != null ? Number(this.eventMetrics.statuses.completed) : null;
  }

  get cancelledCount(): number | null {
    return this.eventStatusesAvailable && this.eventMetrics?.statuses?.cancelled != null ? Number(this.eventMetrics.statuses.cancelled) : null;
  }

  get statusDonutGradient(): string | null {
    const counts = [this.pendingCount, this.confirmedCount, this.doneCount, this.cancelledCount];
    if (counts.some(value => value === null)) return null;
    const values = counts as number[];
    const total = values.reduce((sum, value) => sum + value, 0);
    if (!total) return 'conic-gradient(#e5eaf0 0deg 360deg)';
    const colors = ['#E58200', 'var(--teal)', '#16A34A', '#DC2626'];
    let edge = 0;
    const stops = values.map((value, index) => {
      const start = edge;
      edge += (value / total) * 360;
      return `${colors[index]} ${start}deg ${edge}deg`;
    });
    return `conic-gradient(${stops.join(', ')})`;
  }

  statusTooltip(type: string): string {
    if (type === 'pending') return `${this.pendingCount} rendez-vous en attente aujourd'hui`;
    if (type === 'confirmed') return `${this.confirmedCount} rendez-vous confirmés aujourd'hui`;
    if (type === 'done') return `${this.doneCount} rendez-vous terminés aujourd'hui`;
    return `${this.cancelledCount} rendez-vous annulés aujourd'hui`;
  }

  centerPatientCount(center: string): number | null {
    if (!this.dashboardAvailable || !Object.prototype.hasOwnProperty.call(this.patientsByCentre, center)) return null;
    return this.patientsByCentre[center];
  }

  centerRdvToday(center: string): number | null {
    if (this.todayEventMetrics?.available !== true) return null;
    const value = this.todayEventMetrics.by_centre?.[center];
    return value === null || value === undefined ? null : Number(value);
  }

  centerRevenue(center: string): number | null {
    if (!this.financialAvailable) return null;
    const amount = this.financialMetrics?.payment_totals?.by_centre?.[center]?.recettes?.confirmed_amount;
    return amount === null || amount === undefined ? null : Number(amount);
  }

  centerExpense(center: string): number | null {
    if (!this.financialAvailable) return null;
    const amount = this.financialMetrics?.payment_totals?.by_centre?.[center]?.depenses?.confirmed_amount;
    return amount === null || amount === undefined ? null : Number(amount);
  }

  get centerSummaryRows(): Array<{ name: CenterFilter; patients: number | null; activePatients: number | null; appointments: number | null; receipts: number | null; expenses: number | null; result: number | null }> {
    const centres: CenterFilter[] = this.selectedCenter ? [this.selectedCenter] : ['Tunis', 'Sousse', 'Sfax'];
    return centres.map(name => {
      const receipts = this.centerRevenue(name);
      const expenses = this.centerExpense(name);
      return {
        name,
        patients: this.centerPatientCount(name),
        activePatients: this.activePatientsByCentre?.[name] ?? null,
        appointments: this.centerRdvToday(name),
        receipts,
        expenses,
        result: receipts === null || expenses === null ? null : receipts - expenses
      };
    });
  }

  fillRate(center: string): number | null {
    const rdv = this.centerRdvToday(center);
    if (rdv === null) return null;
    return Math.min(100, Math.round((rdv / 10) * 100));
  }

  get selectedMonthName(): string {
    return this.months[this.selectedMonthIndex] || '';
  }

  centerMonthlyRevenue(center: string): number {
    return Number(this.financialMetrics?.monthly_by_centre?.[center]?.[Number(this.selectedMonthIndex) + 1]?.recettes ?? 0);
  }

  maxCenterMonthlyRevenue(): number {
    return Math.max(this.centerMonthlyRevenue('Tunis'), this.centerMonthlyRevenue('Sousse'), this.centerMonthlyRevenue('Sfax'), 1);
  }

  centerRevenuePercent(center: string): number {
    return Math.round((this.centerMonthlyRevenue(center) / this.maxCenterMonthlyRevenue()) * 100);
  }

  monthlyRevenue(monthIndex: number): number {
    return this.monthlyFinancialValue(monthIndex, 'recettes');
  }

  monthlyExpense(monthIndex: number): number {
    return this.monthlyFinancialValue(monthIndex, 'depenses');
  }

  private monthlyFinancialValue(monthIndex: number, kind: 'recettes' | 'depenses'): number {
    const centers = this.selectedCenter ? [this.selectedCenter] : ['Tunis', 'Sousse', 'Sfax'];
    return centers.reduce((sum, center) => sum + Number(this.financialMetrics?.monthly_by_centre?.[center]?.[monthIndex + 1]?.[kind] ?? 0), 0);
  }

  maxMonthly(): number {
    const values = this.months.flatMap((_, i) => [this.monthlyRevenue(i), this.monthlyExpense(i)]);
    return Math.max(...values, 100);
  }

  revenueBarHeight(i: number): number {
    const v = this.monthlyRevenue(i);
    return v <= 0 ? 4 : Math.max(8, (v / this.maxMonthly()) * 190);
  }

  expenseBarHeight(i: number): number {
    const v = this.monthlyExpense(i);
    return v <= 0 ? 4 : Math.max(8, (v / this.maxMonthly()) * 190);
  }

  marketingBarWidth(value: number): string {
    return `${Math.max(4, Math.min(100, value))}%`;
  }

  get topPatients(): TopPatient[] {
    const colors = ['#1A8FA0', '#7C3AED', '#A16207', '#0284C7', '#DC2626'];
    const todayNames = this.todayEvents
      .map((e: any) => this.patientNameFromEvent(e))
      .filter((name: string) => !!name && name !== 'Patient');

    const uniqueNames = Array.from(new Set(todayNames));

    return uniqueNames.slice(0, 5).map((name: string, i: number) => {
      const p = this.patients.find((x: any) => {
        const full1 = `${x.P_nom || ''} ${x.P_prenom || ''}`.toLowerCase().trim();
        const full2 = `${x.P_prenom || ''} ${x.P_nom || ''}`.toLowerCase().trim();
        const n = name.toLowerCase().trim();
        return full1.includes(n) || full2.includes(n) || n.includes(full1) || n.includes(full2);
      });

      return {
        rank: i + 1,
        initials: this.initials(name),
        name,
        center: p?.P_region || '',
        sessions: this.toNumber(p?.P_nbs || 0),
        amount: 0,
        color: colors[i] || '#1A8FA0'
      };
    });
  }

  initials(name: string): string {
    return String(name || '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase())
      .join('') || 'P';
  }

  get filterLabel(): string {
    const map: Record<PeriodFilter, string> = {
      today: "Aujourd'hui",
      week: 'Cette semaine',
      month: 'Ce mois',
      custom: 'Période personnalisée'
    };
    const period = this.selectedPeriod === 'custom' && this.customStart && this.customEnd
      ? `${this.customStart} → ${this.customEnd}`
      : map[this.selectedPeriod];
    return `${period} · ${this.selectedCenter || 'Tous les centres'}`;
  }
  loadAdminInfo(): void {
    this.service.getSignladmin(1).subscribe({
      next: (res: any) => {
        let adminData = res?.data || res || {};
        if (Array.isArray(adminData)) adminData = adminData[0] || {};

        this.logo = adminData.logo || '';
        this.photo = adminData.img || adminData.photo || '';
      },
      error: (err: any) => {
        console.error('ADMIN INFO ERROR:', err);
        this.logo = '';
        this.photo = '';
      }
    });
  }

mobileMenuOpen = false;

toggleMobileMenu(): void {
  this.mobileMenuOpen = !this.mobileMenuOpen;
}

closeMobileMenu(): void {
  this.mobileMenuOpen = false;
}



onYearChange(): void {
  this.selectedYear = Number(this.selectedYear);

  if (isNaN(this.selectedYear) || this.selectedYear < 2022) {
    this.selectedYear = this.currentYear;
  }

  if (!this.years.includes(this.selectedYear)) {
    this.years.unshift(this.selectedYear);
    this.years.sort((a, b) => b - a);
  }
  if (this.authState.currentUser) this.loadAll();
}


}
