import { AfterViewChecked, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable, Subscription, TimeoutError, forkJoin, of, throwError } from 'rxjs';
import { catchError, distinctUntilChanged, finalize, map, timeout } from 'rxjs/operators';
import { Chart, registerables } from 'chart.js';
import { ServiceService } from '../model/service.service';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';

type ReportTab = 'overview' | 'patients' | 'sessions' | 'billing' | 'recettes' | 'depenses' | 'packs' | 'rfid' | 'transfers' | 'custom';
interface ReportMetric { available: boolean; count: number | null; sum: number | null; by_centre: Array<{ centre: string; row_count: number; amount: number | null }>; by_status?: Array<{label:string;total:number}>; status_available?: boolean; reason?: string; notice?: string; }
interface ReportResponse { success: number; source: string; tab: string; centre: string; period: { from: string | null; to: string | null }; generated_at: string; metrics: Record<string, any>; charts?: Record<string, any>; report_metadata?: { timezone?: string; period_days?: number | null; granularity?: 'day' | 'month' }; notice?: string; }
interface CustomMetricOption { key: string; label: string; apiTab: string; metricKey: string; subMetric?: string; valueField: string; money?: boolean; }

class ReportPayloadError extends Error {
  constructor(message: string) { super(message); this.name = 'ReportPayloadError'; }
}

@Component({ selector: 'app-rapports', templateUrl: './rapports.component.html', styleUrls: ['./rapports.component.css'] })
export class RapportsComponent implements OnInit, OnDestroy, AfterViewChecked {
  readonly tabs: Array<{ id: ReportTab; label: string }> = [
    { id: 'overview', label: 'Vue d’ensemble' }, { id: 'patients', label: 'Patients' },
    { id: 'sessions', label: 'Séances OHB' }, { id: 'billing', label: 'Facturation' },
    { id: 'recettes', label: 'Recettes' }, { id: 'depenses', label: 'Dépenses' }, { id: 'packs', label: 'Packs' },
    { id: 'rfid', label: 'RFID' }, { id: 'transfers', label: 'Virements' }, { id: 'custom', label: 'Personnalisé' }
  ];
  readonly detailReportCards: Array<{ label: string; tab: ReportTab; unavailable?: boolean; note?: string; icon: string }> = [
    { label: 'Patients', tab: 'patients', icon: 'patients' },
    { label: 'Rendez-vous', tab: 'overview', icon: 'calendar' },
    { label: 'Séances OHB', tab: 'sessions', icon: 'sessions' },
    { label: 'Packs', tab: 'packs', icon: 'packs' },
    { label: 'RFID', tab: 'rfid', icon: 'rfid' },
    { label: 'Recettes & dépenses', tab: 'recettes', icon: 'finance' },
    { label: 'Factures', tab: 'billing', icon: 'invoice' },
    { label: 'Virements bancaires', tab: 'transfers', icon: 'transfers' },
    { label: 'Marketing', tab: 'custom', unavailable: true, note: 'L’API reports.php actuelle ne fournit pas de rapport Marketing.', icon: 'marketing' }
  ];
  readonly marketingApiNotice = 'Champ backend manquant : metrics.marketing_sources (répartition des patients par source marketing, filtrée par période et centre).';
  tab: ReportTab = 'overview';
  period = 'month';
  centre = '';
  from = '';
  to = '';
  specificDate = '';
  monthYear = this.currentTunisMonth();
  selectedYear = Number(this.currentTunisDate().slice(0, 4));
  readonly customMetricOptions: CustomMetricOption[] = [
    { key: 'patients_total', label: 'Patients au total', apiTab: 'patients', metricKey: 'patients_total', valueField: 'count' },
    { key: 'patients', label: 'Nouveaux patients', apiTab: 'patients', metricKey: 'patients', valueField: 'count' },
    { key: 'events', label: 'Rendez-vous', apiTab: 'overview', metricKey: 'events', valueField: 'count' },
    { key: 'validated_sessions', label: 'Séances OHB validées', apiTab: 'sessions', metricKey: 'validated_sessions', valueField: 'count' },
    { key: 'factures', label: 'Factures', apiTab: 'billing', metricKey: 'factures', valueField: 'count' },
    { key: 'invoice_payments', label: 'Paiements de factures', apiTab: 'billing', metricKey: 'invoice_payments', valueField: 'count' },
    { key: 'recettes', label: 'Recettes actives', apiTab: 'recettes', metricKey: 'payment_totals', subMetric: 'recettes', valueField: 'active_amount', money: true },
    { key: 'recettes_confirmed', label: 'Recettes encaissées', apiTab: 'recettes', metricKey: 'payment_totals', subMetric: 'recettes', valueField: 'confirmed_amount', money: true },
    { key: 'depenses', label: 'Dépenses actives', apiTab: 'depenses', metricKey: 'payment_totals', subMetric: 'depenses', valueField: 'active_amount', money: true },
    { key: 'depenses_confirmed', label: 'Dépenses payées', apiTab: 'depenses', metricKey: 'payment_totals', subMetric: 'depenses', valueField: 'confirmed_amount', money: true },
    { key: 'balance', label: 'Solde actif', apiTab: 'overview', metricKey: 'payment_totals', valueField: 'active_balance', money: true },
    { key: 'packs', label: 'Packs documentés', apiTab: 'packs', metricKey: 'packs', valueField: 'count' },
    { key: 'pack_payments', label: 'Paiements Packs documentés', apiTab: 'packs', metricKey: 'pack_payments', valueField: 'sum', money: true },
    { key: 'rfid_cards', label: 'Cartes RFID', apiTab: 'rfid', metricKey: 'rfid_cards', valueField: 'count' },
    { key: 'rfid_history', label: 'Événements RFID historiques', apiTab: 'rfid', metricKey: 'rfid_history', valueField: 'count' },
    { key: 'transfers', label: 'Virements', apiTab: 'transfers', metricKey: 'transfers', valueField: 'count' }
  ];
  customMetricSelection: Record<string, boolean> = {
    patients_total: true, events: true, validated_sessions: true, recettes: true, depenses: true, balance: true
  };
  data: ReportResponse | null = null;
  loading = false;
  error = '';
  chartError = '';
  isAuthenticated = false;
  sourceLabel = 'Données autorisées · lecture seule';
  @ViewChild('mainChart') mainChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('secondaryChart') secondaryChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('financeChart') financeChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('sessionsCentreChart') sessionsCentreChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('packTypeChart') packTypeChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('appointmentStatusChart') appointmentStatusChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('patientGrowthChart') patientGrowthChartCanvas?: ElementRef<HTMLCanvasElement>;
  private mainChart?: Chart<any, any, any>;
  private secondaryChart?: Chart<any, any, any>;
  private financeChart?: Chart<any, any, any>;
  private centerChart?: Chart<any, any, any>;
  private overviewCharts: Chart<any, any, any>[] = [];
  private chartsNeedRender = false;
  private chartRenderFrame?: number;
  private authSubscription?: Subscription;
  private centreSubscription?: Subscription;
  private financeRefreshSubscription?: Subscription;
  private requestSubscription?: Subscription;
  private requestGeneration = 0;
  private chartsRegistered = false;
  private readonly requestTimeoutMs = 15000;
  private readonly maxReportResponseChars = 512 * 1024;
  private readonly numberFormatter = new Intl.NumberFormat('fr-FR');
  private readonly moneyFormatter = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  private readonly centerColors: Record<string, string> = { Tunis: '#10aaa7', Sfax: '#3985e8', Sousse: '#8b5cf6' };
  readonly centres = ['Tunis', 'Sfax', 'Sousse'];

  constructor(private http: HttpClient, private api: ServiceService, private centreContext: AdminCenterContextService, private auth: AuthSessionStateService, private zone: NgZone, private changeDetector: ChangeDetectorRef) {}

  ngOnInit(): void {
    // Resolve the initial centre before authentication emits its current user,
    // so first paint starts one correctly scoped request instead of two.
    this.centreSubscription = this.centreContext.selectedCentre$.pipe(distinctUntilChanged()).subscribe(centre => {
      const changed = this.centre !== centre;
      this.centre = centre;
      if (changed && this.isAuthenticated) this.load('centre context');
    });
    this.authSubscription = this.auth.user$.pipe(
      distinctUntilChanged((previous, current) => previous?.id === current?.id && previous?.role === current?.role && previous?.centre_scope === current?.centre_scope)
    ).subscribe(user => {
      this.isAuthenticated = !!user;
      this.data = null;
      this.destroyCharts();
      if (user) {
        this.load('auth state');
      } else {
        this.cancelActiveRequest();
        this.setLoading(false, 'session unavailable');
        this.error = '';
      }
    });
    this.financeRefreshSubscription = this.api.financeRefresh$.subscribe(() => { if (this.isAuthenticated) this.load('financial data changed'); });
  }
  ngOnDestroy(): void {
    this.cancelActiveRequest();
    this.authSubscription?.unsubscribe();
    this.centreSubscription?.unsubscribe();
    this.financeRefreshSubscription?.unsubscribe();
    this.destroyCharts();
  }
  ngAfterViewChecked(): void {
    if (!this.chartsNeedRender || this.chartRenderFrame !== undefined) return;
    // Charts are optional during server rendering, where requestAnimationFrame
    // is unavailable.
    if (typeof requestAnimationFrame !== 'function') {
      this.chartsNeedRender = false;
      return;
    }
    this.chartsNeedRender = false;
    // Two animation frames let the browser paint the completed report before
    // Chart.js does synchronous canvas work on the main thread.
    this.chartRenderFrame = requestAnimationFrame(() => {
      this.chartRenderFrame = requestAnimationFrame(() => {
        this.chartRenderFrame = undefined;
        if (!this.data) return;
        try {
          this.renderCharts();
        } catch {
          this.chartError = 'Les indicateurs sont chargés, mais un graphique n’a pas pu être affiché.';
          this.changeDetector.markForCheck();
        }
      });
    });
  }

  selectTab(tab: ReportTab): void { if (tab === this.tab) return; this.tab = tab; this.load('tab selection'); }
  applyFilters(): void {
    if (this.period === 'custom' && (!this.from || !this.to || this.from > this.to)) {
      this.error = 'Choisissez un intervalle de dates valide.';
      return;
    }
    if (this.period === 'day' && !this.specificDate) { this.error = 'Choisissez le jour à analyser.'; return; }
    if (this.period === 'month_year' && !/^\d{4}-\d{2}$/.test(this.monthYear)) { this.error = 'Choisissez un mois et une année valides.'; return; }
    if (this.period === 'year' && (!Number.isInteger(Number(this.selectedYear)) || Number(this.selectedYear) < 2000 || Number(this.selectedYear) > 2200)) { this.error = 'Choisissez une année valide.'; return; }
    this.load('filter change');
  }
  onPeriodChanged(): void {
    this.error = '';
    // A custom range is not complete when the period selector changes. Wait
    // for both dates instead of issuing an unfiltered request in the meantime.
    if (this.period === 'custom') return;
    if (this.period === 'day' && !this.specificDate) this.specificDate = this.currentTunisDate();
    this.applyFilters();
  }
  private currentTunisDate(): string {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const part = (type: string) => parts.find(item => item.type === type)?.value || '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  }
  private currentTunisMonth(): string { return this.currentTunisDate().slice(0, 7); }
  private periodRange(): { from: string; to: string } {
    const [year, month, day] = this.currentTunisDate().split('-').map(Number);
    const today = new Date(Date.UTC(year, month - 1, day));
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    if (this.period === 'today') return { from: iso(today), to: iso(today) };
    if (this.period === 'last7' || this.period === 'last30') {
      const start = new Date(today);
      start.setUTCDate(today.getUTCDate() - (this.period === 'last7' ? 6 : 29));
      return { from: iso(start), to: iso(today) };
    }
    if (this.period === 'yesterday') { const yesterday = new Date(today); yesterday.setUTCDate(yesterday.getUTCDate() - 1); return { from: iso(yesterday), to: iso(yesterday) }; }
    if (this.period === 'week' || this.period === 'previous_week') {
      const monday = new Date(today); monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7) - (this.period === 'previous_week' ? 7 : 0));
      const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
      return { from: iso(monday), to: iso(sunday) };
    }
    if (this.period === 'previous_month') {
      const first = new Date(Date.UTC(year, month - 2, 1));
      const last = new Date(Date.UTC(year, month - 1, 0));
      return { from: iso(first), to: iso(last) };
    }
    if (this.period === 'day') return { from: this.specificDate, to: this.specificDate };
    if (this.period === 'month_year') {
      const [selectedYear, selectedMonth] = this.monthYear.split('-').map(Number);
      return { from: `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-01`, to: iso(new Date(Date.UTC(selectedYear, selectedMonth, 0))) };
    }
    if (this.period === 'year') return { from: `${this.selectedYear}-01-01`, to: `${this.selectedYear}-12-31` };
    if (this.period === 'all') return { from: '', to: '' };
    if (this.period === 'custom') return { from: this.from, to: this.to };
    return { from: `${year}-${String(month).padStart(2,'0')}-01`, to: iso(today) };
  }

  load(_trigger = 'manual/retry'): void {
    if (!this.isAuthenticated) {
      this.cancelActiveRequest();
      this.setLoading(false, 'not authenticated');
      this.data = null;
      this.destroyCharts();
      return;
    }

    // Guard every entry point (tab/centre/refresh/retry), not only the filter
    // button, so incomplete custom periods can never fall back to all dates.
    if (this.period === 'custom' && (!this.from || !this.to || this.from > this.to)) {
      this.error = 'Choisissez un intervalle de dates valide.';
      this.setLoading(false, 'invalid custom period');
      return;
    }
    if (this.period === 'day' && !this.specificDate) {
      this.error = 'Choisissez le jour à analyser.';
      this.setLoading(false, 'missing report day');
      return;
    }
    if (this.period === 'month_year' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(this.monthYear)) {
      this.error = 'Choisissez un mois et une année valides.';
      this.setLoading(false, 'invalid report month');
      return;
    }
    if (this.period === 'year' && (!Number.isInteger(Number(this.selectedYear)) || Number(this.selectedYear) < 2000 || Number(this.selectedYear) > 2200)) {
      this.error = 'Choisissez une année valide.';
      this.setLoading(false, 'invalid report year');
      return;
    }

    const generation = this.cancelActiveRequest();
    this.setLoading(true, 'request starting');
    this.error = '';
    this.chartError = '';
    this.data = null;
    this.destroyCharts();

    this.sourceLabel = 'Données autorisées · lecture seule';
    const range = this.periodRange();
    const request = this.tab === 'custom'
      ? this.requestCustomReport(range)
      : this.requestReport(this.tab, range);
    this.runRequest(generation, request, response => { this.data = response; });
  }

  private requestReport(tab: string, range: { from: string; to: string }): Observable<ReportResponse> {
    let params = new HttpParams().set('tab', tab).set('from', range.from).set('to', range.to);
    if (this.centre) params = params.set('centre', this.centre);
    return this.http.get(this.api.baseUrl + 'api/reports.php', {
      params, withCredentials: true, observe: 'response', responseType: 'text'
    }).pipe(map(response => this.parseReportResponse(response)));
  }

  private requestCustomReport(range: { from: string; to: string }): Observable<ReportResponse> {
    const selected = this.customMetricOptions.filter(option => this.customMetricSelection[option.key]);
    if (!selected.length) return throwError(() => new ReportPayloadError('Sélectionnez au moins un indicateur pour le rapport personnalisé.'));
    const tabs = [...new Set(selected.map(option => option.apiTab))];
    return forkJoin(tabs.map(tab => this.requestReport(tab, range).pipe(catchError(() => of(null))))).pipe(map(responses => {
      const reports = responses.filter((item): item is ReportResponse => !!item);
      if (!reports.length) throw new ReportPayloadError('Aucun indicateur sélectionné n’est accessible pour ce compte et ce périmètre.');
      const metrics: Record<string, any> = {};
      for (const option of selected) {
        const report = reports.find(item => item.tab === option.apiTab);
        const source = report?.metrics?.[option.metricKey];
        if (!source) continue;
        if (option.subMetric) {
          metrics[option.metricKey] ||= {};
          if (source[option.subMetric]) metrics[option.metricKey][option.subMetric] = source[option.subMetric];
        } else {
          metrics[option.metricKey] = source;
        }
      }
      const paymentTotals = metrics['payment_totals'] || {};
      const overview = reports.find(item => item.tab === 'overview');
      if (selected.some(option => option.key === 'balance') && overview?.metrics?.['payment_totals']) {
        paymentTotals.active_balance = overview.metrics['payment_totals'].active_balance;
        paymentTotals.confirmed_balance = overview.metrics['payment_totals'].confirmed_balance;
      }
      if (Object.keys(paymentTotals).length) metrics['payment_totals'] = paymentTotals;
      const charts: Record<string, any> = {};
      for (const report of reports) {
        for (const [key, value] of Object.entries(report.charts || {})) {
          if (key === 'finance_effective_by_day' || key === 'finance_effective_by_centre') {
            const rowKey = key === 'finance_effective_by_day' ? 'period' : 'centre';
            const merged = new Map<string, any>((charts[key] || []).map((row: any) => [String(row[rowKey]), row]));
            for (const row of (Array.isArray(value) ? value : [])) {
              const id = String((row as any)?.[rowKey] || '');
              if (!id) continue;
              const previous = merged.get(id) || {};
              const next: any = { ...previous, ...(row as any) };
              if (rowKey === 'centre') {
                next.recettes = { ...(previous.recettes || {}), ...((row as any).recettes || {}) };
                next.depenses = { ...(previous.depenses || {}), ...((row as any).depenses || {}) };
              }
              merged.set(id, next);
            }
            charts[key] = [...merged.values()].sort((a, b) => String(a[rowKey]).localeCompare(String(b[rowKey])));
          } else if (key === 'finance_by_month' || key === 'finance_by_day') {
            charts[key] = { ...(charts[key] || {}), ...(value as any) };
          } else {
            charts[key] = value;
          }
        }
      }
      const base = reports[0];
      return { ...base, tab: 'custom', metrics, charts, notice: 'Indicateurs sélectionnés, filtrés par période et centre.' };
    }));
  }

  private parseReportResponse(response: HttpResponse<string>): ReportResponse {
    const raw = response.body;
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw new ReportPayloadError(`L’API a répondu HTTP ${response.status} sans contenu JSON.`);
    }
    if (raw.length > this.maxReportResponseChars) {
      throw new ReportPayloadError('La réponse du rapport dépasse la taille maximale autorisée. Réduisez la période ou contactez l’administrateur.');
    }
    let body: any;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new ReportPayloadError(`La réponse HTTP ${response.status} de l’API n’est pas un JSON valide.`);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.success !== 1
      || typeof body.source !== 'string' || !body.metrics || typeof body.metrics !== 'object' || Array.isArray(body.metrics)) {
      const message = typeof body?.message === 'string' ? body.message : 'La réponse du serveur ne respecte pas le format attendu.';
      throw new ReportPayloadError(message);
    }
    return body as ReportResponse;
  }

  private setLoading(value: boolean, _transition: string): void {
    const apply = () => {
      this.loading = value;
      this.changeDetector.markForCheck();
    };
    if (NgZone.isInAngularZone()) apply(); else this.zone.run(apply);
  }

  private runRequest<T>(generation: number, request: Observable<T>, onSuccess: (response: T) => void): void {
    this.requestSubscription = request.pipe(
      timeout({ first: this.requestTimeoutMs }),
      finalize(() => {
        if (generation === this.requestGeneration) this.requestSubscription = undefined;
        // A source can complete without emitting (timeout({first}) does not
        // turn an early empty completion into an error). Never leave the UI
        // in a permanent loading state in that case.
        if (generation === this.requestGeneration && this.loading) {
          this.zone.run(() => {
            this.setLoading(false, 'finalize fallback');
            if (!this.error) this.error = 'L’API a terminé la requête sans retourner de rapport. Réessayez.';
            this.changeDetector.markForCheck();
          });
        }
      })
    ).subscribe({
      next: response => {
        if (generation !== this.requestGeneration) return;
        this.zone.run(() => {
          try {
            onSuccess(response);
            this.setLoading(false, 'response accepted; KPI ready');
            this.chartsNeedRender = true;
            this.changeDetector.markForCheck();
            this.requestSubscription = undefined;
          } catch (error) {
            this.failed(error);
            this.requestSubscription = undefined;
          }
        });
      },
      error: error => {
        if (generation !== this.requestGeneration) return;
        this.failed(error);
        this.requestSubscription = undefined;
      },
      complete: () => {
        if (generation !== this.requestGeneration || !this.loading) return;
        this.setLoading(false, 'request completed without data');
        if (!this.error) this.error = 'L’API a terminé la requête sans retourner de rapport. Réessayez.';
      }
    });
  }

  private cancelActiveRequest(): number {
    this.requestGeneration += 1;
    this.requestSubscription?.unsubscribe();
    this.requestSubscription = undefined;
    return this.requestGeneration;
  }

  private failed(error: any): void {
    this.setLoading(false, `request failed (${error?.status ?? 'unknown'})`);
    this.data = null;
    this.destroyCharts();
    if (error instanceof TimeoutError) {
      this.error = 'Le rapport d\u00e9passe le d\u00e9lai de 15 secondes. V\u00e9rifiez le serveur API puis r\u00e9essayez.';
    } else if (error instanceof ReportPayloadError) {
      this.error = error.message;
    } else if (error?.status === 401) {
      this.error = 'Votre session a expir\u00e9. Reconnectez-vous pour consulter les rapports.';
    } else if (error?.status === 403) {
      this.error = 'Votre compte n\u2019a pas la permission de consulter ce rapport ou ce centre.';
    } else if (error?.status === 0) {
      this.error = 'L\u2019API locale ne r\u00e9pond pas. V\u00e9rifiez le serveur PHP puis r\u00e9essayez.';
    } else {
      let apiMessage = error?.error?.message;
      if (!apiMessage && typeof error?.error === 'string') {
        try { apiMessage = JSON.parse(error.error)?.message; } catch { /* Fall back to the HTTP status. */ }
      }
      this.error = apiMessage || `Le rapport n\u2019a pas pu \u00eatre charg\u00e9 (HTTP ${error?.status || 'inconnu'}).`;
    }
  }

  metric(name: string): ReportMetric | null { const value = this.data?.metrics?.[name]; return value && typeof value === 'object' ? value as ReportMetric : null; }
  private paymentTotals(): any {
    const unified = this.metric('payment_totals') as any;
    // V5 exposes named summary aliases. Prefer the unified object whenever it
    // exists so historical and ledger registers are never added twice.
    return unified || {
      recettes: this.metric('receipts_summary'),
      depenses: this.metric('expenses_summary'),
      active_balance: (this.metric('financial_balance') as any)?.active,
      confirmed_balance: (this.metric('financial_balance') as any)?.confirmed
    };
  }
  private chartRows(value: any): any[] {
    if (Array.isArray(value)) return value;
    if (value?.available === false) return [];
    if (Array.isArray(value?.labels) && Array.isArray(value?.values)) {
      return value.labels.map((period: any, index: number) => ({ period, value: value.values[index] }));
    }
    if (Array.isArray(value?.data)) return value.data;
    if (Array.isArray(value?.items)) return value.items;
    if (Array.isArray(value?.rows)) return value.rows;
    if (Array.isArray(value?.by_centre)) return value.by_centre;
    if (Array.isArray(value?.by_center)) return value.by_center;
    if (Array.isArray(value?.by_status)) return value.by_status;
    if (Array.isArray(value?.by_day)) return value.by_day;
    if (Array.isArray(value?.by_month)) return value.by_month;
    if (Array.isArray(value?.series)) return value.series;
    if (Array.isArray(value?.by_type)) return value.by_type;
    if (value && typeof value === 'object' && value.available !== true) {
      return Object.entries(value).filter(([, row]) => typeof row === 'number' || (row && typeof row === 'object'))
        .map(([label, row]) => typeof row === 'number' ? { label, count: row } : { label, ...(row as any) });
    }
    return [];
  }
  private centreSummaryRows(): any[] {
    const value: any = this.data?.metrics?.['centre_summary'] ?? this.data?.charts?.['centre_summary'] ?? (this.data as any)?.centre_summary;
    if (Array.isArray(value)) return value;
    if (Array.isArray(value?.items)) return value.items;
    if (Array.isArray(value?.data)) return value.data;
    if (Array.isArray(value?.by_centre)) return value.by_centre;
    if (Array.isArray(value?.by_center)) return value.by_center;
    if (value && typeof value === 'object') {
      return Object.entries(value).filter(([, row]) => !!row && typeof row === 'object')
        .map(([centre, row]) => ({ centre, ...(row as any) }));
    }
    return [];
  }
  private scopedCentreSummaryRows(): any[] {
    const rows = this.centreSummaryRows();
    return this.centre ? rows.filter(row => String(row?.centre ?? row?.center ?? row?.name ?? '') === this.centre) : rows;
  }
  private summaryNumber(row: any, fields: string[]): number | null {
    for (const field of fields) {
      let value = row?.[field];
      if (value && typeof value === 'object') value = value.count ?? value.total ?? value.value ?? value.row_count;
      if (value === null || value === undefined || value === '') continue;
      const number = Number(value);
      if (Number.isFinite(number)) return number;
    }
    return null;
  }
  private summaryAmount(row: any, fields: string[]): number | null {
    for (const field of fields) {
      let value = row?.[field];
      if (value && typeof value === 'object') value = value.active_amount ?? value.amount ?? value.total ?? value.value ?? value.sum;
      if (value === null || value === undefined || value === '') continue;
      const number = Number(value);
      if (Number.isFinite(number)) return number;
    }
    return null;
  }
  private summaryFinancialMetric(fields: string[]): any | null {
    const rows = this.scopedCentreSummaryRows();
    if (!rows.length) return null;
    const byCentre = rows.map(row => ({ centre: String(row?.centre ?? row?.center ?? row?.name ?? ''), amount: this.summaryAmount(row, fields) }))
      .filter(row => !!row.centre);
    if (!byCentre.length || byCentre.some(row => row.amount === null)) return null;
    return { available: true, active_amount: byCentre.reduce((sum, row) => sum + Number(row.amount), 0), by_centre: byCentre };
  }
  private centreSummaryMetric(fields: string[]): ReportMetric | null {
    const source = this.scopedCentreSummaryRows();
    const byCentre = source.map(row => ({
      centre: String(row?.centre ?? row?.center ?? row?.name ?? ''),
      row_count: this.summaryNumber(row, fields), amount: null
    })).filter(row => !!row.centre);
    if (!byCentre.length || byCentre.some(row => row.row_count === null)) return null;
    return { available: true, count: byCentre.reduce((sum, row) => sum + Number(row.row_count), 0), sum: null, by_centre: byCentre as Array<{ centre: string; row_count: number; amount: null }> };
  }
  private summaryBreakdown(field: string): Array<{ label: string; total: number }> {
    const totals = new Map<string, number>();
    let found = false;
    for (const row of this.scopedCentreSummaryRows()) {
      const value = row?.[field];
      if (value === null || value === undefined) continue;
      found = true;
      const entries = Array.isArray(value) ? value : typeof value === 'object'
        ? Object.entries(value).map(([label, total]) => ({ label, total })) : [];
      for (const item of entries) {
        const label = String(item?.label ?? item?.status ?? item?.name ?? item?.type ?? '');
        const total = this.summaryNumber(item, ['total', 'count', 'value', 'packs']);
        if (label && total !== null) totals.set(label, (totals.get(label) || 0) + total);
      }
    }
    return found ? [...totals].map(([label, total]) => ({ label, total })) : [];
  }
  private metricOrCentreSummary(metricName: string, fields: string[]): ReportMetric | null {
    const metric = this.metric(metricName);
    if (metric?.available !== false && metric && metric.count !== null && metric.count !== undefined) return metric;
    return this.centreSummaryMetric(fields) || metric;
  }
  get missingApiFields(): string[] {
    const metrics: any = this.data?.metrics || {};
    const charts: any = this.data?.charts || {};
    const missing: string[] = [];
    const hasCentreSummary = metrics.centre_summary !== undefined || charts.centre_summary !== undefined || (this.data as any)?.centre_summary !== undefined;
    if (!hasCentreSummary) missing.push('metrics.centre_summary');
    if (metrics.packs_current === undefined && !this.centreSummaryMetric(['packs_active'])) missing.push('metrics.packs_current | centre_summary.packs_active');
    if (charts.pack_distribution === undefined) missing.push('charts.pack_distribution');
    if (charts.validated_sessions_by_centre === undefined && !this.centreSummaryMetric(['sessions'])) missing.push('charts.validated_sessions_by_centre | centre_summary.sessions');
    if (charts.pathologies === undefined && charts.pathologies_top === undefined && charts.pathology_distribution === undefined && metrics.pathologies === undefined) missing.push('charts.pathologies');
    if (charts.marketing_sources === undefined && charts.patients_by_marketing_source === undefined && metrics.marketing_sources === undefined) missing.push('charts.marketing_sources');
    if (charts.finance_effective_by_centre === undefined && !this.summaryFinancialMetric(['recettes']) && !this.summaryFinancialMetric(['depenses'])) missing.push('charts.finance_effective_by_centre');
    if (charts.patient_registrations === undefined && charts.patient_registrations_by_day === undefined && charts.patient_registrations_by_month === undefined) {
      missing.push('charts.patient_registrations');
    }
    if (charts.finance_effective_by_day === undefined && charts.finance_by_month === undefined) {
      missing.push('charts.finance_effective_by_day | charts.finance_by_month');
    }
    const events: any = metrics.events;
    if ((!Array.isArray(events?.by_status) || events?.status_available === false)
      && charts.appointments_by_status === undefined && charts.appointment_status_distribution === undefined
      && !this.centreSummaryRows().some(row => row?.appointments_by_status !== undefined)) {
      missing.push('metrics.events.by_status | centre_summary.appointments_by_status');
    }
    return missing;
  }
  private packsCurrentMetric(): any {
    const source: any = this.data?.metrics?.['packs_current'];
    if (source === null || source === undefined) return { available: false, count: null, reason: 'metrics.packs_current absent de la réponse API.' };
    if (typeof source === 'number' || typeof source === 'string') {
      const count = Number(source);
      return Number.isFinite(count) ? { available: true, count } : { available: false, count: null };
    }
    if (source.available === false) return { ...source, count: null };
    const count = this.summaryNumber(source, ['count', 'total', 'current_count', 'active_count', 'packs_current', 'value']);
    return count === null ? { ...source, available: false, count: null, reason: source.reason || 'metrics.packs_current ne contient pas de compteur exploitable.' }
      : { ...source, available: true, count };
  }
  activePackMetric(): any {
    const current = this.packsCurrentMetric();
    if (current.available) return current;
    return this.centreSummaryMetric(['packs_active']) || current;
  }
  get appointmentStatusRows(): Array<{ label: string; total: number; color: string }> {
    const metric: any = this.metric('events');
    const chartStatuses: any = this.data?.charts?.['appointments_by_status'] ?? this.data?.charts?.['appointment_status_distribution'];
    const summaryStatuses = new Map<string, number>();
    for (const summary of this.scopedCentreSummaryRows()) {
      const statuses = summary?.appointments_by_status;
      const rows = Array.isArray(statuses) ? statuses : statuses && typeof statuses === 'object'
        ? Object.entries(statuses).map(([status, total]) => ({ status, total })) : [];
      for (const row of rows) {
        const status = String(row?.label ?? row?.status ?? row?.name ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]/g, '');
        const total = this.summaryNumber(row, ['total', 'count', 'value', 'appointments']);
        if (status && total !== null) summaryStatuses.set(status, (summaryStatuses.get(status) || 0) + total);
      }
    }
    const metricRows = metric?.available !== false && metric?.status_available !== false && Array.isArray(metric?.by_status) ? metric.by_status : [];
    const rawRows = metricRows.length ? metricRows : this.chartRows(chartStatuses).length ? this.chartRows(chartStatuses) : [...summaryStatuses].map(([status, total]) => ({ status, total }));
    const colors: Record<string, string> = { pending: '#e9a52b', enattente: '#e9a52b', confirmed: '#3985e8', confirme: '#3985e8', completed: '#10aaa7', termine: '#10aaa7', cancelled: '#e45e6f', annule: '#e45e6f' };
    const labels: Record<string, string> = { pending: 'En attente', enattente: 'En attente', confirmed: 'Confirmé', confirme: 'Confirmé', completed: 'Terminé', termine: 'Terminé', cancelled: 'Annulé', annule: 'Annulé' };
    return rawRows.map((row: any) => {
      const rawKey = String(row.label ?? row.status ?? row.name ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]/g, '');
      const total = this.summaryNumber(row, ['total', 'count', 'value', 'appointments']);
      return { label: labels[rawKey] || String(row.label ?? row.status ?? row.name ?? 'Autre'), total: Number(total), color: colors[rawKey] || '#8c9aa5' };
    }).filter((row: any) => row.total !== null && Number.isFinite(row.total));
  }
  private reportRows(value: any): Array<{ label:string; value:number; percent:number }> {
    const source = this.chartRows(value);
    const rows = source.map((row: any) => ({
      label: String(row?.label ?? row?.pathology ?? row?.source ?? row?.name ?? 'Autre'),
      value: Number(row?.total ?? row?.count ?? row?.row_count ?? row?.value)
    })).filter((row: any) => Number.isFinite(row.value));
    const maximum = Math.max(...rows.map((row: any) => row.value), 1);
    return rows.map((row: any) => ({ ...row, percent: Math.max(2, Math.round(row.value / maximum * 100)) }));
  }
  get pathologyRows(): Array<{ label:string; value:number; percent:number }> {
    const metrics: any = this.data?.metrics || {}; const charts: any = this.data?.charts || {};
    return this.reportRows(charts.pathologies || charts.pathologies_top || charts.pathology_distribution || metrics.pathologies?.by_pathology || metrics.pathologies);
  }
  get marketingSourceRows(): Array<{ label:string; value:number; percent:number }> {
    const metrics: any = this.data?.metrics || {}; const charts: any = this.data?.charts || {};
    return this.reportRows(charts.marketing_sources || charts.patients_by_marketing_source || metrics.marketing_sources?.by_source || metrics.marketing_sources);
  }
  get hasPackTypeSeries(): boolean {
    const metrics: any = this.data?.metrics || {}; const charts: any = this.data?.charts || {};
    const rows = charts.pack_distribution || charts.packs_by_type || charts.pack_types || metrics.pack_types?.by_type || metrics.pack_types;
    return this.chartRows(rows).length > 0;
  }
  get packTypeRows(): Array<{ label:string; value:number; color:string }> {
    const metrics: any = this.data?.metrics || {}; const charts: any = this.data?.charts || {};
    const raw = charts.pack_distribution || charts.packs_by_type || charts.pack_types || metrics.pack_types?.by_type || metrics.pack_types;
    const normalized = this.chartRows(raw).map((row: any) => ({ ...row, label: row?.label ?? row?.pack_name ?? row?.type ?? row?.name, count: row?.count ?? row?.total_packs ?? row?.packs ?? row?.value }));
    return this.reportRows(normalized).map((row, index) => ({ ...row, color: ['#10aaa7','#3985e8','#8b5cf6','#eaa62c'][index % 4] }));
  }
  private patientGrowthSeries(): { labels:string[]; values:Array<number|null> } {
    const charts: any = this.data?.charts || {};
    const registrations = charts.patient_registrations;
    const day = charts.patient_registrations_by_day ?? registrations?.by_day ?? registrations?.daily;
    const month = charts.patient_registrations_by_month ?? registrations?.by_month ?? registrations?.monthly;
    const series = this.data?.report_metadata?.granularity === 'day' ? (day ?? registrations ?? month) : (month ?? registrations ?? day);
    const rows = this.chartRows(series);
    if (series?.available === false || !rows.length) return { labels: [], values: [] };
    return {
      labels: rows.map((row: any) => String(row.period ?? row.date ?? row.month ?? '')).filter(Boolean),
      values: rows.map((row: any) => {
        const value = row.count ?? row.total ?? row.patients ?? row.new_patients ?? row.value;
        return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
      })
    };
  }
  get hasPatientGrowthSeries(): boolean {
    return this.patientGrowthSeries().labels.length > 0;
  }
  get hasSessionsByCentre(): boolean {
    return this.sessionCentreRows().length > 0;
  }
  private sessionCentreRows(): Array<{ centre: string; row_count: number }> {
    const raw: any = this.data?.charts?.['validated_sessions_by_centre'];
    const chartRows = this.chartRows(raw).map((row: any) => ({
      centre: String(row?.centre ?? row?.center ?? row?.label ?? ''),
      row_count: this.summaryNumber(row, ['count','sessions','validated_sessions','row_count','total','value'])
    })).filter(row => !!row.centre && row.row_count !== null);
    if (chartRows.length) return chartRows as Array<{ centre: string; row_count: number }>;
    const metric = this.metricOrCentreSummary('validated_sessions', ['validated_sessions','sessions_validated','sessions','sessions_count']);
    return metric?.available !== false && !!metric && Array.isArray(metric.by_centre)
      ? metric.by_centre.filter(row => row.row_count !== null && row.row_count !== undefined).map(row => ({ centre: row.centre, row_count: Number(row.row_count) }))
      : [];
  }
  get reportCenterRows(): Array<{ centre:string; patients:string; newPatients:string; appointments:string; sessions:string; packs:string; receipts:string; expenses:string; result:string }> {
    const allSummaries = this.centreSummaryRows();
    const summaries = this.centre ? allSummaries.filter(row => String(row?.centre ?? row?.center ?? row?.name ?? '') === this.centre) : allSummaries;
    const centers = this.centre ? [this.centre] : (summaries.length ? summaries.map(row => String(row?.centre ?? row?.center ?? row?.name ?? '')).filter(Boolean) : this.centres);
    const patientMetric: any = this.metricOrCentreSummary('patients_total', ['patients_total']);
    const newMetric: any = this.metricOrCentreSummary('patients', ['new_patients']);
    const eventMetric: any = this.metricOrCentreSummary('events', ['appointments']);
    const sessionMetric: any = this.metricOrCentreSummary('validated_sessions', ['sessions']);
    const finance: any[] = this.chartRows(this.data?.charts?.['finance_effective_by_centre']);
    const findCount = (metric: any, centre: string, summary: any, fields: string[]): string => {
      const summaryCount = this.summaryNumber(summary, fields);
      if (summaryCount !== null) return this.formatNumber(summaryCount);
      if (!metric?.available || !Array.isArray(metric.by_centre)) return '—';
      const row = metric.by_centre.find((item: any) => item.centre === centre);
      return !row || row.row_count === null || row.row_count === undefined ? '—' : this.formatNumber(Number(row.row_count));
    };
    const rows = centers.map(centre => {
      const summary = summaries.find(row => String(row?.centre ?? row?.center ?? row?.name ?? '') === centre);
      const money = finance.find(row => String(row?.centre ?? row?.center ?? '') === centre);
      const receipts = this.summaryAmount(money, ['recettes']) ?? this.summaryAmount(summary, ['recettes']);
      const expenses = this.summaryAmount(money, ['depenses']) ?? this.summaryAmount(summary, ['depenses']);
      const directResult = this.summaryAmount(summary, ['resultat']);
      const packs = this.summaryNumber(summary, ['packs_active']);
      return {
        centre,
        patients: findCount(patientMetric, centre, summary, ['patients_total']),
        newPatients: findCount(newMetric, centre, summary, ['new_patients']),
        appointments: findCount(eventMetric, centre, summary, ['appointments']),
        sessions: findCount(sessionMetric, centre, summary, ['sessions']),
        packs: packs === null ? '—' : this.formatNumber(packs),
        receipts: receipts === null ? '—' : this.formatMoney(receipts),
        expenses: expenses === null ? '—' : this.formatMoney(expenses),
        result: directResult !== null ? this.formatMoney(directResult) : receipts === null || expenses === null ? '—' : this.formatMoney(receipts - expenses)
      };
    });
    const totals = this.paymentTotals() || {};
    const packsMetric = this.activePackMetric();
    const receiptsMetric = totals.recettes || this.summaryFinancialMetric(['recettes']);
    const expensesMetric = totals.depenses || this.summaryFinancialMetric(['depenses']);
    const summaryResult = this.summaryFinancialMetric(['resultat']);
    const numberValue = (metric: any, field = 'count') => metric?.available !== false && metric?.[field] !== null && metric?.[field] !== undefined ? this.formatNumber(Number(metric[field])) : '—';
    const totalReceipts = receiptsMetric?.available !== false && receiptsMetric?.active_amount !== null && receiptsMetric?.active_amount !== undefined ? Number(receiptsMetric.active_amount) : null;
    const totalExpenses = expensesMetric?.available !== false && expensesMetric?.active_amount !== null && expensesMetric?.active_amount !== undefined ? Number(expensesMetric.active_amount) : null;
    const totalResult = summaryResult?.active_amount ?? (totalReceipts === null || totalExpenses === null ? null : totalReceipts - totalExpenses);
    rows.push({
      centre: 'Total général',
      patients: numberValue(patientMetric), newPatients: numberValue(newMetric),
      appointments: numberValue(eventMetric), sessions: numberValue(sessionMetric), packs: numberValue(packsMetric),
      receipts: totalReceipts === null ? '—' : this.formatMoney(totalReceipts),
      expenses: totalExpenses === null ? '—' : this.formatMoney(totalExpenses),
      result: totalResult === null ? '—' : this.formatMoney(totalResult)
    });
    return rows;
  }
  financeSeries(kind: 'recettes' | 'depenses'): { labels: string[]; values: Array<number | null>; source: 'effective-day' | 'day' | 'month' | null } {
    const charts: any = this.data?.charts || {};
    const daily = charts.finance_effective_by_day;
    const dailyRows = this.chartRows(daily);
    if (daily?.available !== false && dailyRows.length) {
      const values = dailyRows.map((row: any) => {
        const value = row?.[kind]?.active_amount ?? row?.[kind]?.amount ?? row?.[kind];
        return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
      });
      return { labels: dailyRows.map((row: any) => String(row?.period ?? row?.date ?? '')).filter(Boolean), values, source: 'effective-day' };
    }
    const preferDay = this.data?.report_metadata?.granularity === 'day';
    const chart = preferDay ? (charts.finance_by_day || charts.finance_by_month) : (charts.finance_by_month || charts.finance_by_day);
    const keys = kind === 'recettes' ? ['recette','recettes','revenue','revenues'] : ['depense','depenses','expense','expenses'];
    let series: any = keys.map(key => chart?.[key]).find(value => value !== undefined);
    let rows = this.chartRows(series);
    if (!rows.length && chart && (Array.isArray(chart) || Array.isArray(chart.data))) {
      series = chart;
      rows = this.chartRows(chart).filter((row: any) => row?.[kind] !== undefined || row?.[keys[0]] !== undefined);
    }
    if (!rows.length || series?.available === false) return { labels: [], values: [], source: null };
    return {
      labels: rows.map((row: any) => String(row?.period ?? row?.month ?? row?.date ?? '')).filter(Boolean),
      values: rows.map((row: any) => {
        const raw = row?.amount ?? row?.[kind] ?? row?.[keys[0]] ?? row?.value;
        const value = raw && typeof raw === 'object' ? raw.amount ?? raw.active_amount ?? raw.confirmed_amount : raw;
        return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
      }),
      source: chart === charts.finance_by_day ? 'day' : 'month'
    };
  }
  get financeSeriesIsDaily(): boolean {
    return this.financeSeries('recettes').source === 'effective-day' || this.financeSeries('recettes').source === 'day'
      || this.financeSeries('depenses').source === 'effective-day' || this.financeSeries('depenses').source === 'day';
  }
  formatNumber(value: number | null | undefined): string { return value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : this.numberFormatter.format(Number(value)); }
  dateRange(): { from: string; to: string } { return this.periodRange(); }
  formatMoney(value: number | null | undefined): string { return value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : `${this.moneyFormatter.format(Number(value))} DT`; }
  appointmentStatusNote(metric: ReportMetric | null): string {
    if (metric?.notice) return metric.notice;
    const statuses = this.appointmentStatusRows;
    if (statuses.length) return statuses.map(item => `${item.label}: ${this.formatNumber(item.total)}`).join(' · ');
    if (!metric?.available || metric.status_available !== true) return metric?.reason || 'Statuts indisponibles pour cette période';
    return 'Aucun rendez-vous sur cette période';
  }
  barWidth(value: number | null, metric: ReportMetric): number { const max = Math.max(...(metric.by_centre || []).map(x => Number(x.row_count) || 0), 1); return Math.max(2, Math.round((Number(value) || 0) / max * 100)); }
  exportCsv(): void {
    if (!this.data) return;
    const range = this.periodRange();
    const rows: string[][] = [
      ['Rapport BorealForest', this.tab], ['Centre', this.centerLabel], ['Période', this.periodLabel],
      ['Du', range.from || '—'], ['Au', range.to || '—'], ['Indicateurs', 'Valeurs agrégées autorisées']
    ];
    const metrics = this.data.metrics || {};
    const paymentTotals: any = this.paymentTotals();
    for (const [key, value] of Object.entries(metrics)) {
      if (!value || typeof value !== 'object') continue;
      const metric: any = value;
      if (key === 'payment_totals' || key === 'finance_ledger' || (paymentTotals && ['recettes','depenses','benefice_net'].includes(key))) continue;
      rows.push([this.metricLabel(key), metric.available === false ? 'Indisponible' : this.formatNumber(metric.count), metric.sum == null ? '—' : this.formatMoney(Number(metric.sum))]);
      (metric.by_centre || []).forEach((item: any) => rows.push([`${this.metricLabel(key)} · ${item.centre || 'Centre non déterminé'}`, item.row_count == null ? '—' : this.formatNumber(Number(item.row_count)), item.amount == null ? '—' : this.formatMoney(Number(item.amount))]));
      (metric.by_status || []).forEach((item: any) => rows.push([`${this.metricLabel(key)} · ${item.label}`, this.formatNumber(Number(item.total)), '—']));
    }
    if (paymentTotals && typeof paymentTotals === 'object') {
      for (const kind of ['recettes','depenses']) {
        const values = paymentTotals[kind];
        if (!values) continue;
        const label = kind === 'recettes' ? 'Recettes' : 'Dépenses';
        rows.push([`${label} actives`, this.formatNumber(Number(values.active_count)), this.formatMoney(values.active_amount)]);
        rows.push([`${label} confirmées`, this.formatNumber(Number(values.confirmed_count)), this.formatMoney(values.confirmed_amount)]);
        rows.push([`${label} en attente`, this.formatNumber(Number(values.pending_count)), this.formatMoney(values.pending_amount)]);
        rows.push([`${label} au statut non déterminé`, this.formatNumber(Number(values.unknown_count)), this.formatMoney(values.unknown_amount)]);
      }
      if (paymentTotals.active_balance !== undefined) rows.push(['Solde actif', '—', this.formatMoney(paymentTotals.active_balance)]);
      if (paymentTotals.confirmed_balance !== undefined) rows.push(['Solde confirmé', '—', this.formatMoney(paymentTotals.confirmed_balance)]);
    }
    const csv = rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    this.download(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), `borealforest-rapport-${this.tab}.csv`);
  }
  exportExcel(): void {
    if (!this.data) return;
    const rows: string[][] = [
      ['Rapport BorealForest', this.tab], ['Centre', this.centerLabel], ['Période', this.periodLabel],
      ['Du', this.data.period.from || '—'], ['Au', this.data.period.to || '—'],
      ['Indicateur', 'Centre', 'Nombre', 'Montant']
    ];
    for (const row of this.detailRows) rows.push([row.metric, row.centre, row.count, row.amount]);
    for (const kpi of this.kpis) rows.push([kpi.label, this.centerLabel, kpi.value, kpi.note]);
    const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const table = rows.map((row, index) => `<Row>${row.map(cell => `<Cell${index === 5 ? ' ss:StyleID="Header"' : ''}><Data ss:Type="String">${escape(String(cell))}</Data></Cell>`).join('')}</Row>`).join('');
    const workbook = `<?xml version="1.0" encoding="UTF-8"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#DDF4F3" ss:Pattern="Solid"/></Style></Styles><Worksheet ss:Name="Rapport"><Table>${table}</Table></Worksheet></Workbook>`;
    this.download(new Blob([workbook], { type: 'application/vnd.ms-excel;charset=utf-8' }), `borealforest-rapport-${this.tab}.xls`);
  }
  printPdf(): void { window.print(); }
  private download(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  get kpis(): Array<{label:string; value:string; note:string; variation?:string}> {
    if (!this.data) return [];
    const metricKpi = (label: string, metric: any, field = 'count', note?: string, money = false) => {
      const available = metric && metric.available !== false && metric[field] !== null && metric[field] !== undefined;
      const variationValue = metric?.variation_percent ?? metric?.change_percent;
      const variation = available && variationValue !== null && variationValue !== undefined && Number.isFinite(Number(variationValue))
        ? `${Number(variationValue) >= 0 ? '+' : ''}${Number(variationValue).toLocaleString('fr-FR')} % vs période précédente`
        : undefined;
      return { label, value: available ? (money ? this.formatMoney(Number(metric[field])) : this.formatNumber(Number(metric[field]))) : '—', note: note || metric?.reason || (available ? 'Périmètre sélectionné' : 'Indicateur indisponible pour ce périmètre'), variation };
    };
    const totals = this.paymentTotals() || {};
    if (this.tab === 'overview') {
      const patients = this.metricOrCentreSummary('patients_total', ['patients_total']);
      const newPatients = this.metricOrCentreSummary('patients', ['new_patients','patients_new','new_patient_count','patients_created']);
      const appointments = this.metricOrCentreSummary('events', ['appointments','appointments_count','rendezvous','rdv_count']);
      const sessions = this.metricOrCentreSummary('validated_sessions', ['sessions']);
      const modernSessions = this.centreSummaryMetric(['modern_sessions']);
      const legacySessions = this.centreSummaryMetric(['legacy_rfid_sessions']);
      const sessionSourceNote = modernSessions && legacySessions ? `${this.formatNumber(modernSessions.count)} modernes · ${this.formatNumber(legacySessions.count)} RFID historique` : 'Validations confirmées';
      const soonExhausted = this.centreSummaryMetric(['packs_soon_exhausted'])?.count;
      const soonExpired = this.centreSummaryMetric(['packs_soon_expired'])?.count;
      const packNote = [`Stock actuel · hors nouveaux packs`, soonExhausted === null || soonExhausted === undefined ? '' : `${this.formatNumber(soonExhausted)} bientôt épuisés`, soonExpired === null || soonExpired === undefined ? '' : `${this.formatNumber(soonExpired)} bientôt expirés`].filter(Boolean).join(' · ');
      const packs = this.activePackMetric();
      const receipts = totals.recettes || this.summaryFinancialMetric(['recettes']);
      const expenses = totals.depenses || this.summaryFinancialMetric(['depenses']);
      const summaryResult = this.summaryFinancialMetric(['resultat']);
      const resultAvailable = receipts?.available !== false && expenses?.available !== false
        && receipts?.active_amount !== null && receipts?.active_amount !== undefined
        && expenses?.active_amount !== null && expenses?.active_amount !== undefined;
      const result = summaryResult?.active_amount ?? (resultAvailable ? Number(receipts.active_amount) - Number(expenses.active_amount) : null);
      return [
        metricKpi('Patients au total', patients, 'count', 'Dossiers du périmètre autorisé'),
        metricKpi('Nouveaux patients', newPatients, 'count', 'Créés pendant la période'),
        metricKpi('Rendez-vous', appointments, 'count', this.appointmentStatusNote(appointments)),
        metricKpi('Séances réalisées', sessions, 'count', sessions?.reason || sessionSourceNote),
        metricKpi('Packs actifs', packs, 'count', packs?.reason || packNote),
        metricKpi('Recettes', receipts, 'active_amount', receipts ? `${this.formatNumber(receipts.active_count)} opérations · ${this.formatMoney(receipts.confirmed_amount)} encaissées` : undefined, true),
        metricKpi('Dépenses', expenses, 'active_amount', expenses ? `${this.formatNumber(expenses.active_count)} opérations · ${this.formatMoney(expenses.confirmed_amount)} payées` : undefined, true),
        { label: 'Résultat financier', value: result === null ? '—' : this.formatMoney(result), note: result === null ? 'Indisponible sans recettes et dépenses accessibles' : 'Recettes moins dépenses · période sélectionnée' }
      ];
    }
    if (this.tab === 'patients') {
      const total = this.metricOrCentreSummary('patients_total', ['patients_total']);
      const recent = this.metricOrCentreSummary('patients', ['new_patients']);
      const centres = total?.by_centre || [];
      return [metricKpi('Patients au total', total, 'count', 'Cumul autorisé'), metricKpi('Nouveaux patients', recent, 'count', 'Créés pendant la période'), ...centres.map(row => ({ label: `Patients · ${row.centre}`, value: this.formatNumber(Number(row.row_count)), note: 'Répartition autorisée' }))];
    }
    if (this.tab === 'sessions') {
      const sessions = this.metricOrCentreSummary('validated_sessions', ['sessions']);
      return [metricKpi('Séances OHB validées', sessions, 'count', sessions?.reason || 'Séances validées uniquement')];
    }
    if (this.tab === 'billing') {
      const invoices = this.metric('factures');
      const payments = this.metric('invoice_payments');
      const balance = this.metric('invoice_balance');
      return [
        metricKpi('Factures', invoices),
        metricKpi('Montant facturé', invoices, 'sum', invoices?.reason, true),
        metricKpi('Paiements confirmés', payments, 'count', payments?.available ? this.formatMoney(payments.sum) : payments?.reason),
        ...(balance ? [metricKpi('Reste à payer', balance, 'sum', balance.reason, true)] : [])
      ];
    }
    if (this.tab === 'recettes' || this.tab === 'depenses') {
      const kind = this.tab === 'recettes' ? 'recettes' : 'depenses';
      const amountKind = this.tab === 'recettes' ? 'encaissé' : 'payé';
      const amount = totals[kind];
      if (!amount) return [{ label: this.tab === 'recettes' ? 'Recettes' : 'Dépenses', value: '—', note: 'Agrégat financier indisponible pour ce compte' }];
      return [
        metricKpi(this.tab === 'recettes' ? 'Total actif' : 'Total actif', amount, 'active_amount', `${this.formatNumber(amount.active_count)} opérations`, true),
        metricKpi(`Réellement ${amountKind}`, amount, 'confirmed_amount', amount.unknown_amount === null || amount.unknown_amount === undefined ? 'Statut de paiement partiellement inconnu' : `${this.formatMoney(amount.unknown_amount)} au statut non déterminé`, true),
        metricKpi('En attente', amount, 'pending_amount', 'Montant confirmé par les registres disponibles', true)
      ];
    }
    if (this.tab === 'packs') {
      const packs = this.activePackMetric();
      const payments = this.metric('pack_payments');
      const statuses = (packs as any)?.by_status || this.summaryBreakdown('packs_by_status');
      return [metricKpi('Packs documentés', packs), metricKpi('Paiements documentés', payments, 'count', payments?.available ? this.formatMoney(payments.sum) : payments?.reason), ...statuses.map((row: any) => ({ label: String(row.label), value: this.formatNumber(Number(row.total)), note: 'Packs documentés' }))];
    }
    if (this.tab === 'rfid') {
      const cards: any = this.metric('rfid_cards');
      const history = this.metric('rfid_history');
      const inactive = cards?.available && cards.count !== null && cards.active_count !== null ? Number(cards.count) - Number(cards.active_count) : null;
      return [metricKpi('Cartes enregistrées', cards), metricKpi('Cartes actives', cards, 'active_count', 'Stock actuel'), { label: 'Cartes inactives', value: inactive === null ? '—' : this.formatNumber(inactive), note: 'Calculé depuis les comptes réels de cartes' }, metricKpi('Événements RFID enregistrés', history, 'count', history?.reason || 'Événements du journal disponible')];
    }
    if (this.tab === 'transfers') {
      const transfers: any = this.metric('transfers');
      const amounts = transfers?.confirmed_amounts || {};
      const pending = transfers?.by_status?.find((item: any) => /attente/i.test(String(item.label)))?.total;
      return [metricKpi('Opérations', transfers), { label: 'Entrants confirmés', value: amounts.incoming === undefined ? '—' : this.formatMoney(Number(amounts.incoming)), note: 'Virements confirmés' }, { label: 'Sortants confirmés', value: amounts.outgoing === undefined ? '—' : this.formatMoney(Number(amounts.outgoing)), note: 'Virements confirmés' }, { label: 'Transferts internes', value: amounts.internal === undefined ? '—' : this.formatMoney(Number(amounts.internal)), note: 'Virements confirmés' }, { label: 'En attente', value: pending === undefined ? '—' : this.formatNumber(Number(pending)), note: 'Opérations non confirmées' }];
    }
    if (this.tab === 'custom') {
      return this.customMetricOptions.filter(option => this.customMetricSelection[option.key]).map(option => {
        const metric: any = this.data?.metrics?.[option.metricKey];
        const value = option.subMetric ? metric?.[option.subMetric]?.[option.valueField] : option.valueField === 'active_balance' ? metric?.[option.valueField] : metric?.[option.valueField];
        const available = value !== null && value !== undefined && (option.subMetric ? !!metric?.[option.subMetric] : metric?.available !== false);
        return { label: option.label, value: available ? (option.money ? this.formatMoney(Number(value)) : this.formatNumber(Number(value))) : '—', note: available ? 'Valeur réelle · périmètre sélectionné' : 'Indicateur indisponible pour ce compte ou ce centre' };
      });
    }
    return [];
  }

  trackKpi(_index: number, kpi: { label: string }): string { return kpi.label; }

  get distributionRows(): Array<{label:string; value:number; color:string}> {
    if (this.tab === 'transfers') {
      const amounts: any = (this.metric('transfers') as any)?.confirmed_amounts;
      return amounts ? [
        { label: 'Entrants confirmés', value: Number(amounts.incoming), color: '#12A5A2' },
        { label: 'Sortants confirmés', value: Number(amounts.outgoing), color: '#F19A38' },
        { label: 'Transferts internes', value: Number(amounts.internal), color: '#4384D6' }
      ].filter(row => Number.isFinite(row.value)) : [];
    }
    if (this.tab === 'recettes' || this.tab === 'depenses') {
      const kind = this.tab === 'recettes' ? 'recettes' : 'depenses';
      const effectiveByCentre: any[] = this.chartRows(this.data?.charts?.['finance_effective_by_centre']);
      return effectiveByCentre.map((row, index) => {
        const amount = row?.[kind]?.active_amount;
        const label = String(row?.centre || 'Autre');
        return { label, value: amount == null ? Number.NaN : Number(amount), color: this.centerColors[label] || ['#6679bb','#30a37c','#d46a79'][index % 3] };
      }).filter(row => Number.isFinite(row.value));
    }
    if (this.tab === 'packs') return this.packTypeRows;
    const patientsMetric: any = this.metric('patients_total');
    const metric: any = this.tab === 'overview' || this.tab === 'patients' ? (patientsMetric?.by_centre?.length ? patientsMetric : this.centreSummaryMetric(['patients_total','total_patients','patient_count','patients']))
      : this.tab === 'billing' ? this.metric('factures')
      : null;
    const rows = this.tab === 'billing' ? (metric?.by_status || []) : (metric?.by_centre || []);
    return rows.map((row: any, index: number) => {
      const label = String(row.centre || row.label || 'Autre');
      const value = Number(row.amount ?? row.row_count ?? row.total);
      return { label, value, color: this.centerColors[label] || ['#6679bb','#30a37c','#d46a79'][index % 3] };
    }).filter((row: {label:string; value:number; color:string}) => Number.isFinite(row.value));
  }
  get distributionTotal(): number { return this.distributionRows.reduce((sum, row) => sum + row.value, 0); }
  distributionPercent(value: number): string { return this.distributionTotal > 0 ? `${Math.round(value / this.distributionTotal * 100)} %` : '—'; }
  get distributionNote(): string { return this.tab === 'overview' || this.tab === 'patients' ? 'Cumul des dossiers autorisés par centre' : 'Valeurs renvoyées pour la période sélectionnée'; }
  get centerLabel(): string { return this.centre || 'Tous les centres'; }
  get periodLabel(): string {
    const labels: Record<string,string> = { today: 'Aujourd’hui', last7: '7 derniers jours', last30: '30 derniers jours', yesterday: 'Hier', week: 'Cette semaine', previous_week: 'Semaine dernière', month: 'Ce mois', previous_month: 'Mois précédent', day: 'Jour précis', month_year: 'Mois et année', year: 'Cette année', custom: 'Période personnalisée', all: 'Toutes les dates' };
    return labels[this.period] || 'Période sélectionnée';
  }
  get customMetricCount(): number { return this.customMetricOptions.filter(option => this.customMetricSelection[option.key]).length; }
  get hasFinanceSeries(): boolean {
    return this.financeSeries('recettes').labels.length > 0 || this.financeSeries('depenses').labels.length > 0;
  }
  get hasMainChartSeries(): boolean {
    const charts: any = this.data?.charts || {};
    if (['recettes','depenses'].includes(this.tab)) {
      return this.financeSeries(this.tab as 'recettes' | 'depenses').labels.length > 0;
    }
    if (this.tab === 'overview' || this.tab === 'sessions') {
      if (this.tab === 'overview' && charts.appointments_by_day?.available && Array.isArray(charts.appointments_by_day.data)) return charts.appointments_by_day.data.length > 0;
      if (this.tab === 'sessions' && this.sessionCentreRows().length) return true;
      const series = this.tab === 'sessions' ? (charts.validated_sessions_by_day || charts.validated_sessions_by_month) : (charts.sessions_by_day || charts.sessions_by_month);
      return this.chartRows(series).length > 0 && series?.available !== false;
    }
    if (this.tab === 'patients') return !!this.metric('patients_total')?.by_centre?.length;
    if (this.tab === 'billing') return !!this.metric('factures')?.by_centre?.length;
    return ['packs','transfers'].includes(this.tab) && this.distributionRows.length > 0;
  }
  get mainChartTitle(): string {
    if (this.tab === 'recettes' || this.tab === 'depenses') {
      const unit = this.financeSeriesIsDaily ? 'jour' : 'mois';
      return `${this.tab === 'recettes' ? 'Recettes' : 'Dépenses'} par ${unit}`;
    }
    if (this.tab === 'overview') return `Rendez-vous par ${this.data?.charts?.['appointments_by_day']?.available ? 'jour' : 'mois'}`;
    if (this.tab === 'sessions' && this.sessionCentreRows().length) return 'Séances validées par centre';
    if (this.tab === 'sessions') return `Séances validées par ${this.data?.report_metadata?.granularity || 'mois'}`;
    const titles: Record<string,string> = { overview: 'Rendez-vous au fil du temps', patients: 'Patients par centre', sessions: 'Séances validées au fil du temps', billing: 'Factures par centre', recettes: 'Recettes au fil du temps', depenses: 'Dépenses au fil du temps', packs: 'Statut des packs documentés', transfers: 'Virements confirmés par type', rfid: 'Activité RFID' };
    return titles[this.tab] || 'Indicateurs sélectionnés';
  }
  get financeChartNote(): string {
    const sources = [this.financeSeries('recettes').source, this.financeSeries('depenses').source].filter(Boolean);
    return sources.includes('month') ? 'La courbe mensuelle reprend les agrégats historiques disponibles. Les cartes de synthèse utilisent les montants financiers unifiés.' : '';
  }
  get distributionTitle(): string {
    const titles: Record<string,string> = { overview: 'Patients par centre', patients: 'Patients par centre', billing: 'Factures par statut', recettes: 'Recettes par centre', depenses: 'Dépenses par centre', packs: 'Packs par statut', transfers: 'Virements confirmés' };
    return titles[this.tab] || 'Répartition';
  }
  kpiIcon(label: string): string {
    const value = label.toLocaleLowerCase('fr');
    if (value.includes('patient')) return 'patients';
    if (value.includes('rendez')) return 'calendar';
    if (value.includes('séance') || value.includes('session')) return 'sessions';
    if (value.includes('facture') || value.includes('paiement')) return 'invoice';
    if (value.includes('recette') || value.includes('entrant') || value.includes('solde')) return 'money';
    if (value.includes('dépense') || value.includes('sortant')) return 'expense';
    if (value.includes('pack') || value.includes('rfid') || value.includes('carte')) return 'settings';
    return 'profit';
  }
  get activeBalance(): number | null { const value = this.paymentTotals()?.active_balance; return value === null || value === undefined ? null : Number(value); }
  get confirmedBalance(): number | null { const value = this.paymentTotals()?.confirmed_balance; return value === null || value === undefined ? null : Number(value); }
  get detailRows(): Array<{metric:string; centre:string; count:string; amount:string}> {
    const rows: Array<{metric:string; centre:string; count:string; amount:string}> = [];
    for (const [key, value] of Object.entries(this.data?.metrics || {})) {
      const metric: any = value;
      if (!metric || !Array.isArray(metric.by_centre)) continue;
      if (this.data?.metrics?.['payment_totals'] && ['recettes','depenses'].includes(key)) continue;
      for (const row of metric.by_centre) rows.push({ metric: this.metricLabel(key), centre: String(row.centre || 'Centre non déterminé'), count: row.row_count == null ? '—' : this.formatNumber(Number(row.row_count)), amount: row.amount == null ? '—' : this.formatMoney(Number(row.amount)) });
    }
    const financeCentres: any[] = (this.data?.charts?.['finance_effective_by_centre'] as any[]) || [];
    for (const row of financeCentres) {
      const centre = String(row?.centre || 'Centre non déterminé');
      for (const kind of ['recettes', 'depenses']) {
        if (this.tab !== 'overview' && this.tab !== kind) continue;
        const totals = row?.[kind];
        if (!totals) continue;
        rows.push({ metric: kind === 'recettes' ? 'Recettes actives' : 'Dépenses actives', centre, count: totals.active_count == null ? '—' : this.formatNumber(Number(totals.active_count)), amount: totals.active_amount == null ? '—' : this.formatMoney(Number(totals.active_amount)) });
      }
    }
    return rows;
  }
  metricLabel(key: string): string {
    const labels: Record<string,string> = { patients_total: 'Patients cumulés', patients: 'Nouveaux patients', events: 'Rendez-vous', factures: 'Factures', recettes: 'Recettes actives', depenses: 'Dépenses actives', validated_sessions: 'Séances validées', packs: 'Packs documentés' };
    return labels[key] || key;
  }
  get hasActiveBreakdown(): boolean { return this.distributionRows.length > 0; }
  private destroyCharts(): void {
    if (this.chartRenderFrame !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.chartRenderFrame);
      this.chartRenderFrame = undefined;
    }
    this.mainChart?.destroy(); this.secondaryChart?.destroy(); this.financeChart?.destroy(); this.centerChart?.destroy();
    this.overviewCharts.forEach(chart => chart.destroy()); this.overviewCharts = [];
    this.mainChart = undefined; this.secondaryChart = undefined; this.financeChart = undefined; this.centerChart = undefined;
    this.chartsNeedRender = false;
  }

  private renderCharts(): void {
    this.chartsNeedRender = false;
    if (!this.chartsRegistered) { Chart.register(...registerables); this.chartsRegistered = true; }
    this.mainChart?.destroy(); this.secondaryChart?.destroy(); this.financeChart?.destroy(); this.centerChart?.destroy();
    this.overviewCharts.forEach(chart => chart.destroy()); this.overviewCharts = [];
    const main = this.mainChartCanvas?.nativeElement;
    const secondary = this.secondaryChartCanvas?.nativeElement;
    if (!this.data) return;
    const charts: any = this.data.charts || {};
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const animation = { duration: reducedMotion ? 0 : 850, easing: 'easeOutQuart' as const };
    const gradient = (canvas: HTMLCanvasElement, top: string, bottom: string): CanvasGradient => {
      const context = canvas.getContext('2d')!;
      const fill = context.createLinearGradient(0, 0, 0, Math.max(canvas.clientHeight, 180));
      fill.addColorStop(0, top); fill.addColorStop(1, bottom); return fill;
    };
    const centerPlugin = (total: number) => ({ id: 'boreal-donut-center', afterDraw: (chart: any) => {
      const { ctx, chartArea } = chart; if (!chartArea) return;
      const x = (chartArea.left + chartArea.right) / 2; const y = (chartArea.top + chartArea.bottom) / 2;
      ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#17334a'; ctx.font = '800 25px Segoe UI, sans-serif'; ctx.fillText(this.formatNumber(total), x, y - 5);
      ctx.fillStyle = '#75889a'; ctx.font = '600 10px Segoe UI, sans-serif'; ctx.fillText('TOTAL', x, y + 18); ctx.restore();
    } });
    const makeLine = (canvas: HTMLCanvasElement, labels: string[], sets: Array<{label:string;data:Array<number|null>;color:string}>) => {
      if (!labels.length || !sets.length) return undefined;
      return new Chart(canvas, { type: 'line', data: { labels, datasets: sets.map(set => ({ label: set.label, data: set.data, borderColor: set.color, backgroundColor: gradient(canvas, `${set.color}45`, `${set.color}00`), fill: true, tension: .36, borderWidth: 2.5, pointRadius: labels.length > 24 ? 1.5 : 3, pointHoverRadius: 5, spanGaps: false })) }, options: { responsive: true, maintainAspectRatio: false, animation, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, padding: 18 } }, tooltip: { enabled: true, callbacks: { title: (items: any[]) => String(items[0]?.label || '') } } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } }, y: { beginAtZero: true, grid: { color: '#edf2f5' } } } } } as any);
    };
    const makeDonut = (canvas: HTMLCanvasElement | undefined, rows: Array<{label:string;value:number;color:string}>) => {
      if (!canvas || !rows.length) return undefined;
      return new Chart(canvas, { type: 'doughnut', data: { labels: rows.map(row => row.label), datasets: [{ data: rows.map(row => row.value), backgroundColor: rows.map(row => row.color), borderColor: '#fff', borderWidth: 3, hoverOffset: 8 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: '72%', animation, plugins: { legend: { display: false }, tooltip: { enabled: true } } }, plugins: [centerPlugin(rows.reduce((total, row) => total + row.value, 0))] } as any);
    };

    if (main && ['recettes', 'depenses'].includes(this.tab)) {
      const series = this.financeSeries(this.tab as 'recettes' | 'depenses');
      const noun = this.tab === 'recettes' ? 'Recettes' : 'Dépenses';
      const qualifier = series.source === 'month' ? 'historiques / confirmées' : 'actives';
      this.mainChart = makeLine(main, series.labels, [{ label: `${noun} ${qualifier} (DT)`, data: series.values, color: this.tab === 'recettes' ? '#10a7a2' : '#e59a38' }]);
    } else if (main && this.tab === 'sessions' && this.sessionCentreRows().length) {
      const rows = this.sessionCentreRows();
      this.mainChart = new Chart(main, { type: 'bar', data: { labels: rows.map(row => row.centre), datasets: [{ label: 'Séances validées', data: rows.map(row => row.row_count), backgroundColor: rows.map(row => this.centerColors[row.centre] || '#10aaa7'), borderRadius: 8, borderSkipped: false }] }, options: { responsive: true, maintainAspectRatio: false, animation, plugins: { legend: { display: false }, tooltip: { enabled: true } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#edf2f5' } } } } } as any);
    } else if (main && (this.tab === 'overview' || this.tab === 'sessions')) {
      const series = this.tab === 'overview' && charts.appointments_by_day?.available
        ? charts.appointments_by_day
        : this.tab === 'sessions'
          ? (this.data.report_metadata?.granularity === 'day' ? charts.validated_sessions_by_day || charts.validated_sessions_by_month : charts.validated_sessions_by_month)
          : (this.data.report_metadata?.granularity === 'day' ? charts.sessions_by_day || charts.sessions_by_month : charts.sessions_by_month);
      const seriesRows = this.chartRows(series);
      if (series?.available !== false && seriesRows.length) {
        const field = this.tab === 'sessions' ? 'sessions' : 'appointments';
        this.mainChart = makeLine(main, seriesRows.map((row: any) => String(row.period ?? row.date ?? row.month)), [{ label: this.tab === 'sessions' ? 'Séances OHB validées' : 'Rendez-vous', data: seriesRows.map((row: any) => { const value = row[field] ?? row.count ?? row.total ?? row.value; return value === null || value === undefined ? null : Number(value); }), color: '#11a7a0' }]);
      }
    } else if (main && (this.tab === 'patients' || this.tab === 'billing')) {
      const metric = this.tab === 'patients' ? this.metric('patients_total') : this.metric('factures');
      const rows = metric?.by_centre || [];
      if (rows.length) {
        const colors = rows.map(row => this.centerColors[String(row.centre)] || '#7b8db2');
        this.mainChart = new Chart(main, { type: 'bar', data: { labels: rows.map(row => String(row.centre || 'Centre non déterminé')), datasets: [{ label: this.tab === 'patients' ? 'Patients' : 'Factures', data: rows.map(row => Number(row.row_count)), backgroundColor: colors, borderRadius: 8, borderSkipped: false }] }, options: { responsive: true, maintainAspectRatio: false, animation, indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { enabled: true } }, scales: { x: { beginAtZero: true, grid: { color: '#edf2f5' } }, y: { grid: { display: false } } } } } as any);
      }
    } else if (main && this.tab === 'packs') {
      const rows = this.distributionRows;
      if (rows.length) this.mainChart = new Chart(main, { type: 'doughnut', data: { labels: rows.map(row => row.label), datasets: [{ data: rows.map(row => row.value), backgroundColor: rows.map(row => row.color), borderColor: '#fff', borderWidth: 3, hoverOffset: 8 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: '72%', animation, plugins: { legend: { display: false }, tooltip: { enabled: true } } }, plugins: [centerPlugin(this.distributionTotal)] } as any);
    } else if (main && this.tab === 'transfers') {
      const rows = this.distributionRows;
      if (rows.length) this.mainChart = new Chart(main, { type: 'doughnut', data: { labels: rows.map(row => row.label), datasets: [{ data: rows.map(row => row.value), backgroundColor: rows.map(row => row.color), borderColor: '#fff', borderWidth: 3, hoverOffset: 8 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: '72%', animation, plugins: { legend: { display: false }, tooltip: { enabled: true } } }, plugins: [centerPlugin(this.distributionTotal)] } as any);
    }

    if (secondary && this.distributionRows.length && !['packs', 'transfers'].includes(this.tab)) {
      const rows = this.distributionRows;
      this.secondaryChart = new Chart(secondary, { type: 'doughnut', data: { labels: rows.map(row => row.label), datasets: [{ data: rows.map(row => row.value), backgroundColor: rows.map(row => row.color), borderColor: '#fff', borderWidth: 3, hoverOffset: 8 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: '72%', animation, plugins: { legend: { display: false }, tooltip: { enabled: true } } }, plugins: [centerPlugin(this.distributionTotal)] } as any);
    }

    if (this.tab === 'overview') {
      const receipts = this.financeSeries('recettes');
      const expenses = this.financeSeries('depenses');
      const labels = [...new Set([...receipts.labels, ...expenses.labels])].sort();
      const seriesMap = (series: { labels: string[]; values: Array<number | null> }) => new Map(series.labels.map((label, index) => [label, series.values[index]]));
      const receiptValues = seriesMap(receipts);
      const expenseValues = seriesMap(expenses);
      const canvas = this.financeChartCanvas?.nativeElement;
      if (canvas) this.financeChart = makeLine(canvas, labels, [
        ...(receipts.source ? [{ label: receipts.source === 'month' ? 'Recettes historiques / confirmées (DT)' : 'Recettes actives (DT)', data: labels.map(label => receiptValues.get(label) ?? null), color: '#10a7a2' }] : []),
        ...(expenses.source ? [{ label: expenses.source === 'month' ? 'Dépenses historiques / confirmées (DT)' : 'Dépenses actives (DT)', data: labels.map(label => expenseValues.get(label) ?? null), color: '#e59a38' }] : [])
      ]);

      const sessionCanvas = this.sessionsCentreChartCanvas?.nativeElement;
      const sessionRows = this.sessionCentreRows();
      if (sessionCanvas && sessionRows.length) this.overviewCharts.push(new Chart(sessionCanvas, {
        type: 'bar', data: { labels: sessionRows.map(row => row.centre), datasets: [{ label: 'Séances validées', data: sessionRows.map(row => row.row_count), backgroundColor: sessionRows.map(row => this.centerColors[row.centre] || '#10aaa7'), borderRadius: 7, borderSkipped: false }] },
        options: { responsive: true, maintainAspectRatio: false, animation, plugins: { legend: { display: false }, tooltip: { enabled: true } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#edf2f5' } } } }
      } as any));

      const packCanvas = this.packTypeChartCanvas?.nativeElement;
      const packChart = makeDonut(packCanvas, this.packTypeRows);
      if (packChart) this.overviewCharts.push(packChart);

      const statusCanvas = this.appointmentStatusChartCanvas?.nativeElement;
      const statusRows = this.appointmentStatusRows.map(row => ({ label: row.label, value: row.total, color: row.color }));
      const statusChart = makeDonut(statusCanvas, statusRows);
      if (statusChart) this.overviewCharts.push(statusChart);

      const growth = this.patientGrowthSeries();
      const growthCanvas = this.patientGrowthChartCanvas?.nativeElement;
      if (growthCanvas) {
        const growthChart = makeLine(growthCanvas, growth.labels, [{ label: 'Nouveaux patients', data: growth.values, color: '#3985e8' }]);
        if (growthChart) this.overviewCharts.push(growthChart);
      }
    }
  }
}
