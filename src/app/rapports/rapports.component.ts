import { AfterViewChecked, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable, Subscription, TimeoutError } from 'rxjs';
import { distinctUntilChanged, finalize, timeout } from 'rxjs/operators';
import { Chart, registerables } from 'chart.js';
import { ServiceService } from '../model/service.service';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';

type ReportTab = 'overview' | 'patients' | 'sessions' | 'billing' | 'recettes' | 'depenses' | 'packs' | 'rfid' | 'transfers' | 'custom';
interface ReportMetric { available: boolean; count: number | null; sum: number | null; by_centre: Array<{ centre: string; row_count: number; amount: number | null }>; by_status?: Array<{label:string;total:number}>; status_available?: boolean; reason?: string; notice?: string; }
interface ReportResponse { success: number; source: string; tab: string; centre: string; period: { from: string | null; to: string | null }; generated_at: string; metrics: Record<string, any>; charts?: Record<string, any>; notice?: string; }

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
  tab: ReportTab = 'overview';
  period = 'month';
  centre = '';
  from = '';
  to = '';
  data: ReportResponse | null = null;
  loading = false;
  error = '';
  chartError = '';
  isAuthenticated = false;
  sourceLabel = 'borealforest_historique · lecture seule';
  @ViewChild('mainChart') mainChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('secondaryChart') secondaryChartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('financeChart') financeChartCanvas?: ElementRef<HTMLCanvasElement>;
  private mainChart?: Chart<any, any, any>;
  private secondaryChart?: Chart<any, any, any>;
  private financeChart?: Chart<any, any, any>;
  private chartsNeedRender = false;
  private chartRenderFrame?: number;
  private authSubscription?: Subscription;
  private centreSubscription?: Subscription;
  private requestSubscription?: Subscription;
  private requestGeneration = 0;
  private chartsRegistered = false;
  private readonly requestTimeoutMs = 15000;
  private readonly maxReportResponseChars = 512 * 1024;
  private readonly numberFormatter = new Intl.NumberFormat('fr-FR');
  private readonly moneyFormatter = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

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
  }
  ngOnDestroy(): void {
    this.cancelActiveRequest();
    this.authSubscription?.unsubscribe();
    this.centreSubscription?.unsubscribe();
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
  applyFilters(): void { this.load('filter change'); }
  private periodRange(): { from: string; to: string } {
    const today = new Date();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if (this.period === 'today') return { from: iso(today), to: iso(today) };
    if (this.period === 'year') return { from: `${today.getFullYear()}-01-01`, to: iso(today) };
    if (this.period === 'all') return { from: '', to: '' };
    if (this.period === 'custom') return { from: this.from, to: this.to };
    return { from: `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-01`, to: iso(today) };
  }

  load(_trigger = 'manual/retry'): void {
    if (!this.isAuthenticated) {
      this.cancelActiveRequest();
      this.setLoading(false, 'not authenticated');
      this.data = null;
      this.destroyCharts();
      return;
    }

    const generation = this.cancelActiveRequest();
    this.setLoading(true, 'request starting');
    this.error = '';
    this.chartError = '';
    this.data = null;
    this.destroyCharts();

    this.sourceLabel = 'borealforest_historique · lecture seule';
    const range = this.periodRange();
    const apiTab = this.tab === 'custom' ? 'overview' : this.tab;
    let params = new HttpParams().set('tab', apiTab).set('from', range.from).set('to', range.to);
    if (this.centre) params = params.set('centre', this.centre);
    // Read the response as text so an empty body or invalid JSON is handled
    // explicitly here instead of depending on browser-specific JSON parsing.
    this.runRequest(generation, this.http.get(this.api.baseUrl + 'api/reports.php', {
      params, withCredentials: true, observe: 'response', responseType: 'text'
    }), response => {
      this.data = this.parseReportResponse(response);
    });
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
  formatNumber(value: number | null | undefined): string { return value === null || value === undefined ? 'Indisponible' : this.numberFormatter.format(value); }
  dateRange(): { from: string; to: string } { return this.periodRange(); }
  formatMoney(value: number | null | undefined): string { return value === null || value === undefined ? 'Indisponible' : `${this.moneyFormatter.format(value)} DT`; }
  appointmentStatusNote(metric: ReportMetric | null): string {
    if (metric?.notice) return metric.notice;
    if (!metric?.available || metric.status_available !== true) return 'Statuts indisponibles pour ce périmètre';
    return metric.by_status?.length ? metric.by_status.map(item => `${item.label}: ${this.formatNumber(item.total)}`).join(' · ') : 'Aucun rendez-vous sur cette période';
  }
  barWidth(value: number | null, metric: ReportMetric): number { const max = Math.max(...(metric.by_centre || []).map(x => Number(x.row_count) || 0), 1); return Math.max(2, Math.round((Number(value) || 0) / max * 100)); }
  exportCsv(): void {
    if (!this.data) return;
    const rows: string[][] = [['Rapport BorealForest', this.tab], ['Centre', this.centre || 'Tous les centres'], ['Période', `${this.periodRange().from || 'Toutes'} – ${this.periodRange().to || 'Toutes'}`], ['Source', this.sourceLabel]];
    Object.entries(this.data?.metrics || {}).forEach(([key, value]) => { if (value && typeof value === 'object') { const m = value as ReportMetric; rows.push([key, m.available ? String(m.count ?? '') : 'Indisponible', m.sum === null ? '' : String(m.sum)]); (m.by_centre || []).forEach(c => rows.push([`${key} · ${c.centre}`, String(c.row_count), c.amount === null ? '' : String(c.amount)])); (m.by_status || []).forEach(s => rows.push([`${key} · ${s.label}`, String(s.total)])); } });
    const csv = rows.map(row => row.map(cell => `"${String(cell).replace(/"/g,'""')}"`).join(';')).join('\r\n');
    this.download(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), `borealforest-rapport-${this.tab}.csv`);
  }
  printPdf(): void { window.print(); }
  private download(blob: Blob, name: string): void { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }

  get kpis(): Array<{label:string; value:string; note:string}> {
    if (!this.data) return [];
    if (this.tab === 'packs') {
      const m=this.metric('packs');
      return [{label:'Packs enregistrés',value:m?.available?this.formatNumber(m.count):'Indisponible',note:m?.reason||'borealforest_historique'}];
    }
    if (this.tab === 'transfers') {
      const m=this.metric('transfers');
      return [{label:'Virements',value:m?.available?this.formatNumber(m.count):'Indisponible',note:m?.reason||'borealforest_historique · périmètre autorisé'}];
    }
    if (this.tab === 'rfid') {
      const cards=this.metric('rfid_cards'); const periodCards=this.metric('rfid_cards_period'); const history=this.metric('rfid_history'); const periodHistory=this.metric('rfid_history_period');
      return [
        {label:'Cartes RFID enregistrées',value:cards?.available?this.formatNumber(cards.count):'Indisponible',note:'Stock actuel · tous historiques'},
        {label:'Cartes actives',value:cards?.available?this.formatNumber((cards as any).active_count):'Indisponible',note:'État enregistré · tous historiques'},
        {label:'Cartes attribuées sur la période',value:periodCards?.available?this.formatNumber(periodCards.count):'Indisponible',note:periodCards?.reason||'Date d’attribution · période sélectionnée'},
        {label:'Événements RFID historiques',value:history?.available?this.formatNumber(history.count):'Indisponible',note:'Journal complet · tous historiques'},
        {label:'Événements RFID sur la période',value:periodHistory?.available?this.formatNumber(periodHistory.count):'Indisponible',note:periodHistory?.reason||'created_at · période sélectionnée'}
      ];
    }
    if (this.tab === 'sessions') {
      const m=this.metric('validated_sessions');
      return [{label:'Séances OHB validées',value:m?.available?this.formatNumber(m.count):'Indisponible',note:m?.reason||'Registre de validation OHB'}];
    }
    if (this.tab === 'billing') {
      const invoices=this.metric('factures');
      const payments=this.metric('invoice_payments');
      return [
        {label:'Factures',value:invoices?.available?this.formatNumber(invoices.count):'Indisponible',note:invoices?.sum===null?'Montant historique indisponible':this.formatMoney(invoices?.sum)},
        {label:'Paiements confirmés',value:payments?.available?this.formatNumber(payments.count):'Indisponible',note:payments?.available?this.formatMoney(payments.sum):payments?.reason||'Registre des paiements de factures'}
      ];
    }
    if (this.tab === 'recettes') {
      const revenue=this.metric('recettes');
      const ledger=this.metric('finance_ledger') as any;
      return [
        {label:'Recettes historiques',value:revenue?.available?this.formatMoney(revenue.sum):'Indisponible',note:revenue?.available?`${this.formatNumber(revenue.count)} enregistrements · lecture seule`:revenue?.reason||'Source recette indisponible'},
        {label:'Recettes confirmées',value:ledger?.available?this.formatMoney(ledger.receipts_confirmed):'Indisponible',note:ledger?.available?'Registre financier confirmé · distinct de l’historique':'Registre financier indisponible'}
      ];
    }
    if (this.tab === 'depenses') {
      const expenses=this.metric('depenses');
      const ledger=this.metric('finance_ledger') as any;
      return [
        {label:'Dépenses historiques',value:expenses?.available?this.formatMoney(expenses.sum):'Indisponible',note:expenses?.available?`${this.formatNumber(expenses.count)} enregistrements · lecture seule`:expenses?.reason||'Source depense indisponible'},
        {label:'Dépenses confirmées',value:ledger?.available?this.formatMoney(ledger.expenses_confirmed):'Indisponible',note:ledger?.available?'Registre financier confirmé · distinct de l’historique':'Registre financier indisponible'}
      ];
    }
    if (this.tab === 'custom') {
      const patients=this.metric('patients'); const events=this.metric('events');
      return [
        {label:'Nouveaux patients',value:patients?.available?this.formatNumber(patients.count):'Indisponible',note:'Période sélectionnée'},
        {label:'Rendez-vous',value:events?.available?this.formatNumber(events.count):'Indisponible',note:this.appointmentStatusNote(events)}
      ];
    }
    if (this.tab !== 'overview' && this.tab !== 'patients') return [];
    const patients = this.metric('patients'); const total = this.metric('patients_total'); const events = this.metric('events'); const invoices = this.metric('factures'); const revenue = this.metric('recettes'); const expenses = this.metric('depenses'); const ledger = this.metric('finance_ledger') as any;
    return [
      {label:'Patients au total', value:total?.available ? this.formatNumber(total.count) : 'Indisponible', note:'Tous les dossiers autorisés'},
      {label:'Nouveaux patients', value:patients?.available ? this.formatNumber(patients.count) : 'Indisponible', note:'Période sélectionnée'},
      {label:'Rendez-vous', value:events?.available ? this.formatNumber(events.count) : 'Indisponible', note:this.appointmentStatusNote(events)},
      {label:'Factures', value:invoices?.available ? this.formatNumber(invoices.count) : 'Indisponible', note:invoices?.sum === null ? 'Montant indisponible' : this.formatMoney(invoices?.sum)},
      {label:'Recettes', value:revenue?.available ? this.formatMoney(revenue.sum) : 'Indisponible', note:'Historique · lecture seule'},
      {label:'Dépenses', value:expenses?.available ? this.formatMoney(expenses.sum) : 'Indisponible', note:'Historique · lecture seule'},
      {label:'Nouvelles recettes confirmées', value:ledger?.available ? this.formatMoney(ledger.receipts_confirmed) : 'Indisponible', note:'Registre InnoDB · séparé de l’historique'},
      {label:'Nouvelles dépenses confirmées', value:ledger?.available ? this.formatMoney(ledger.expenses_confirmed) : 'Indisponible', note:'Registre InnoDB · séparé de l’historique'},
      {label:'Écritures financières en attente', value:ledger?.available ? this.formatNumber(ledger.pending_count) : 'Indisponible', note:'Non incluses dans les montants confirmés'}
    ];
  }
  trackKpi(_index: number, kpi: { label: string }): string { return kpi.label; }

  get hasActiveBreakdown(): boolean {
    const metric = this.tab === 'overview' || this.tab === 'patients' ? this.metric('patients_total')
      : this.tab === 'billing' ? this.metric('factures')
      : this.tab === 'recettes' ? this.metric('recettes')
      : this.tab === 'depenses' ? this.metric('depenses') : null;
    return !!(this.tab === 'billing' ? metric?.by_status?.length : metric?.by_centre?.length);
  }

  private destroyCharts(): void {
    if (this.chartRenderFrame !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.chartRenderFrame);
      this.chartRenderFrame = undefined;
    }
    this.mainChart?.destroy(); this.secondaryChart?.destroy(); this.financeChart?.destroy();
    this.mainChart = undefined; this.secondaryChart = undefined; this.financeChart = undefined; this.chartsNeedRender = false;
  }
  private renderCharts(): void {
    this.chartsNeedRender = false;
    if (!this.chartsRegistered) {
      Chart.register(...registerables);
      this.chartsRegistered = true;
    }
    this.mainChart?.destroy(); this.secondaryChart?.destroy(); this.financeChart?.destroy();
    const main = this.mainChartCanvas?.nativeElement; const secondary = this.secondaryChartCanvas?.nativeElement;
    if (!main) return;
    const charts = (this.data as any)?.charts || {};
    if (this.tab === 'packs') {
      const statuses=this.metric('packs')?.by_status||[];
      if(statuses.length) this.mainChart=new Chart(main,{type:'doughnut',data:{labels:statuses.map(x=>String(x.label)),datasets:[{data:statuses.map(x=>Number(x.total)||0),backgroundColor:['#178a95','#65b5a7','#e8b75b']}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom'},tooltip:{enabled:true}}}});
      return;
    }
    if (this.tab === 'transfers') {
      const types=charts.confirmed_transfers_by_type;
      if(types?.available&&types.data?.length) this.mainChart=new Chart(main,{type:'doughnut',data:{labels:types.data.map((x:any)=>String(x.label)),datasets:[{data:types.data.map((x:any)=>Number(x.total)||0),backgroundColor:['#168b96','#e0a456','#6485a4']}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom'},tooltip:{enabled:true}}}});
      return;
    }
    if (this.tab === 'rfid') return;
    if (!this.data) return;
    if (['finance','recettes','depenses'].includes(this.tab)) {
      const months = charts.finance_by_month || {}; const map = new Map<string, {recette:number;depense:number}>();
      (months.recette?.data || []).forEach((x:any)=>map.set(x.period,{...(map.get(x.period)||{recette:0,depense:0}),recette:Number(x.amount)||0}));
      (months.depense?.data || []).forEach((x:any)=>map.set(x.period,{...(map.get(x.period)||{recette:0,depense:0}),depense:Number(x.amount)||0}));
      const labels=[...map.keys()].sort();
      const datasets:any[]=[];
      if(this.tab!=='depenses' && months.recette?.available) datasets.push({label:'Recettes (DT)',data:labels.map(x=>map.get(x)!.recette),backgroundColor:'#1694a0'});
      if(this.tab!=='recettes' && months.depense?.available) datasets.push({label:'Dépenses (DT)',data:labels.map(x=>map.get(x)!.depense),backgroundColor:'#e0a456'});
      if(labels.length&&datasets.length) this.mainChart=new Chart(main,{type:'bar',data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom'},tooltip:{enabled:true}},scales:{y:{beginAtZero:true}}}});
    } else if (['patients','billing'].includes(this.tab)) {
      const metric=this.tab==='patients'?this.metric('patients_total'):this.metric('factures'); const rows=metric?.by_centre||[];
      if(rows.length) this.mainChart=new Chart(main,{type:'bar',data:{labels:rows.map(x=>String(x.centre||'Centre non déterminé')),datasets:[{label:this.tab==='patients'?'Patients':'Factures',data:rows.map(x=>Number(x.row_count)||0),backgroundColor:'#168b96',borderRadius:6}]},options:{responsive:true,maintainAspectRatio:false,animation:false,indexAxis:'y',plugins:{legend:{display:false},tooltip:{enabled:true}},scales:{x:{beginAtZero:true}}}});
    } else if (['overview','sessions'].includes(this.tab)) {
      const series=this.tab==='sessions'?charts.validated_sessions_by_month:charts.sessions_by_month;
      if(series?.available && series.data?.length) this.mainChart=new Chart(main,{type:'line',data:{labels:series.data.map((x:any)=>x.period),datasets:[{label:this.tab==='sessions'?'Séances OHB validées':'Rendez-vous enregistrés',data:series.data.map((x:any)=>Number(this.tab==='sessions'?x.sessions:x.appointments)||0),borderColor:'#168b96',backgroundColor:'#168b9622',tension:.3}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom'},tooltip:{enabled:true}},scales:{y:{beginAtZero:true}}}});
    }
    const centreMetric = this.tab==='overview' || this.tab==='patients' ? this.metric('patients_total')
      : this.tab==='billing' ? this.metric('factures')
      : this.tab==='recettes' ? this.metric('recettes')
      : this.tab==='depenses' ? this.metric('depenses') : null;
    const centres = this.tab==='billing' ? (centreMetric?.by_status || []) : (centreMetric?.by_centre || []);
    const centreValuesAreAmounts = this.tab==='recettes' || this.tab==='depenses';
    if(secondary && centres.length) this.secondaryChart=new Chart(secondary,{type:'doughnut',data:{labels:centres.map((x:any)=>String(x.centre||x.label||'Centre non déterminé')),datasets:[{data:centres.map((x:any)=>Number(centreValuesAreAmounts?x.amount:(x.row_count??x.total))||0),backgroundColor:['#168b96','#407ca2','#e0a456','#9c83bd']}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom'},tooltip:{enabled:true}}}});
    if(this.tab==='overview' && charts.finance_by_month){
      const canvas=this.financeChartCanvas?.nativeElement; const finance=charts.finance_by_month; const financeMap=new Map<string,{revenue:number;expense:number}>();
      (finance.recette?.data||[]).forEach((x:any)=>financeMap.set(x.period,{...(financeMap.get(x.period)||{revenue:0,expense:0}),revenue:Number(x.amount)||0}));
      (finance.depense?.data||[]).forEach((x:any)=>financeMap.set(x.period,{...(financeMap.get(x.period)||{revenue:0,expense:0}),expense:Number(x.amount)||0}));
      const financeLabels=[...financeMap.keys()].sort(); const financeSets:any[]=[];
      if(finance.recette?.available) financeSets.push({label:'Recettes (DT)',data:financeLabels.map(x=>financeMap.get(x)!.revenue),backgroundColor:'#1694a0'});
      if(finance.depense?.available) financeSets.push({label:'Dépenses (DT)',data:financeLabels.map(x=>financeMap.get(x)!.expense),backgroundColor:'#e0a456'});
      if(canvas&&financeLabels.length&&financeSets.length) this.financeChart=new Chart(canvas,{type:'bar',data:{labels:financeLabels,datasets:financeSets},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom'},tooltip:{enabled:true}},scales:{y:{beginAtZero:true}}}});
    }
  }
}

