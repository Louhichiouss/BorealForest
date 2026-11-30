import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { FormBuilder, Validators } from '@angular/forms';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';
import { AdminCenterContextService } from '../shared/admin-center-context.service';
import { AuthSessionStateService } from '../shared/auth-session-state.service';
import { AdminPopupService } from '../shared/admin-popup.service';

type MarketingTab = 'overview' | 'roi' | 'renewals' | 'activities';

interface MarketingActivity { id: number; campaign_id: number | null; centre: string; activity_type: 'event'|'social'; title: string; description: string|null; starts_at: string|null; ends_at: string|null; status: string; }

interface MarketingCampaign {
  id?: number | string | null;
  name: string;
  platform: string;
  centre: string;
  budget: number | null;
  messages_whatsapp: number | null;
  messages_messenger: number | null;
  messages_instagram: number | null;
  patients_booked: number | null;
  patients_paid: number | null;
  revenue: number | null;
  start_date: string;
  end_date: string;
  notes?: string;
}

interface MarketingReminder {
  service_name: string;
  amount: number;
  currency: string;
  renewal_type: string;
  next_payment: string;
  reminder_days: number;
}

@Component({
  selector: 'app-marketing',
  templateUrl: './marketing.component.html',
  styleUrls: ['./marketing.component.css']
})
export class MarketingComponent implements OnInit, OnDestroy {
  apiAuthenticated = false;
  activeTab: MarketingTab = 'overview';

  logo = '';
  photo = '';

  campaigns: MarketingCampaign[] = [];
  reminders: MarketingReminder[] = [];
  campaignsError = '';
  remindersError = '';
  campaignsAvailable = false;
  remindersAvailable = false;
  campaignMutationsAvailable = false;
  reminderPaymentAvailable = false;
  activitiesAvailable = false;
  activityMutationsAvailable = false;
  activities: MarketingActivity[] = [];
  activitiesError = '';
  activityEditId: number | null = null;
  activityForm = this.fb.group({ centre: ['', Validators.required], activity_type: ['event', Validators.required], title: ['', [Validators.required, Validators.maxLength(160)]], description: ['', Validators.maxLength(5000)], starts_at: [''], ends_at: [''], status: ['planned', Validators.required] });
  isEditMode = false;
selectedPeriod: 'month' | 'year' | 'custom' = 'month';
customStart = '';
customEnd = '';
  marketingForm = this.fb.group({
    id: [null as number | string | null],
    name: ['', Validators.required],
    platform: ['Facebook + Instagram', Validators.required],
    centre: ['Tous', Validators.required],
    budget: [0, Validators.required],
    messages_whatsapp: [0],
    messages_messenger: [0],
    messages_instagram: [0],
    patients_booked: [0],
    patients_paid: [0],
    revenue: [0],
    start_date: ['', Validators.required],
    end_date: ['', Validators.required],
    notes: ['']
  });

  constructor(
    private appcomponent: AppComponent,
    private fb: FormBuilder,
    private service: ServiceService,
    private centerContext: AdminCenterContextService,
    private authState: AuthSessionStateService,
    private popup: AdminPopupService
  ) {}

  selectedCentre = '';
  private centerSubscription?: Subscription;
  private authSubscription?: Subscription;

  ngOnInit(): void {
    this.centerSubscription = this.centerContext.selectedCentre$.subscribe(center => {
      const changed = this.selectedCentre !== center;
      this.selectedCentre = center;
      if (changed && this.apiAuthenticated) { this.loadCampaigns(); this.loadActivities(); }
    });
    this.authSubscription = this.authState.user$.subscribe(user => {
      this.apiAuthenticated = !!user;
      if (user) { this.loadAdmin(); this.loadCapabilities(); this.loadCampaigns(); this.loadReminders(); this.loadActivities(); }
      else {
        this.campaigns = [];
        this.reminders = [];
        this.campaignsAvailable = false;
        this.remindersAvailable = false;
        this.campaignsError = '';
        this.remindersError = '';
        this.campaignMutationsAvailable = false;
        this.reminderPaymentAvailable = false;
        this.activitiesAvailable = false; this.activityMutationsAvailable = false; this.activities = []; this.activitiesError = ''; this.activityEditId = null;
        this.isEditMode = false;
      }
    });
  }

  ngOnDestroy(): void { this.centerSubscription?.unsubscribe(); this.authSubscription?.unsubscribe(); }

  setTab(tab: MarketingTab): void {
    this.activeTab = tab;
  }

  loadCampaigns(): void {
    this.campaignsError = '';
    this.campaignsAvailable = false;
    this.service.getMarketingCampaigns(this.selectedCentre).subscribe({
      next: (res: any) => {
        const data = res?.data || res || [];
        this.campaigns = data.map((c: any) => this.normalizeCampaign(c));
        this.campaignsAvailable = true;
      },
      error: (error: any) => {
        this.campaigns = [];
        this.campaignsAvailable = false;
        this.campaignsError = error?.status === 401 ? 'Connectez-vous pour consulter les campagnes.'
          : error?.status === 403 ? 'Votre compte ne peut pas consulter les campagnes de ce centre.'
          : `Chargement des campagnes impossible (HTTP ${error?.status || 'réseau'}).`;
      }
    });
  }

  private loadCapabilities(): void {
    this.campaignMutationsAvailable = false;
    this.reminderPaymentAvailable = false;
    this.activityMutationsAvailable = false;
    this.service.getMutationCapabilities().subscribe({
      next: (response: any) => {
        this.campaignMutationsAvailable = Number(response?.success) === 1
          && response?.capabilities?.marketing === true;
        this.reminderPaymentAvailable = Number(response?.success) === 1
          && response?.capabilities?.marketingReminderPayments === true;
        this.activityMutationsAvailable = Number(response?.success) === 1
          && response?.capabilities?.marketingEvents === true;
      },
      error: () => {
        this.campaignMutationsAvailable = false;
        this.reminderPaymentAvailable = false;
        this.activityMutationsAvailable = false;
      }
    });
  }

  loadActivities(): void {
    this.activitiesError = ''; this.activitiesAvailable = false;
    this.service.getMarketingEvents(this.selectedCentre).subscribe({
      next: (res: any) => { if (Number(res?.success) !== 1 || !Array.isArray(res?.data)) { this.activities=[]; this.activitiesError='Réponse des activités Marketing invalide.'; return; } this.activities=res.data; this.activitiesAvailable=true; },
      error: (error: any) => { this.activities=[]; this.activitiesError=error?.error?.message || `Chargement des activités impossible (HTTP ${error?.status || 'réseau'}).`; }
    });
  }

  saveActivity(): void {
    if (!this.apiAuthenticated || !this.activityMutationsAvailable) return;
    if (this.activityForm.invalid) { this.activityForm.markAllAsTouched(); return; }
    const form=this.activityForm.getRawValue();
    const payload={...form,starts_at:this.toMysqlDateTime(form.starts_at),ends_at:this.toMysqlDateTime(form.ends_at),...(this.activityEditId?{id:this.activityEditId}:{})};
    const request=this.activityEditId?this.service.updateMarketingEvent(payload):this.service.addMarketingEvent(payload);
    request.subscribe({next:(res:any)=>{if(Number(res?.success)!==1){this.activitiesError=res?.message||'Activité non enregistrée.';this.popup.notify(this.activitiesError,'error','Activités Marketing');return;}this.popup.notify(this.activityEditId?'Activité modifiée.':'Activité enregistrée.','success','Activités Marketing');this.resetActivityForm();this.loadActivities();},error:(error:any)=>{this.activitiesError=error?.error?.message||`Enregistrement impossible (HTTP ${error?.status||'réseau'}).`;this.popup.notify(this.activitiesError,'error','Activités Marketing');}});
  }

  editActivity(activity: MarketingActivity): void {
    if(!this.activityMutationsAvailable)return;this.activityEditId=activity.id;
    this.activityForm.patchValue({centre:activity.centre,activity_type:activity.activity_type,title:activity.title,description:activity.description||'',starts_at:this.toInputDateTime(activity.starts_at),ends_at:this.toInputDateTime(activity.ends_at),status:activity.status});
  }

  async archiveActivity(activity: MarketingActivity): Promise<void> {
    if(!this.activityMutationsAvailable||!await this.popup.confirm('Cette activite sera archivee et restera consultable.', 'Archiver l’activite', 'Archiver'))return;
    this.service.deleteMarketingEvent(activity.id).subscribe({next:(res:any)=>{if(Number(res?.success)===1){this.popup.notify('Activité archivée.','success','Activités Marketing');this.loadActivities();}else{this.activitiesError=res?.message||'Archivage impossible.';this.popup.notify(this.activitiesError,'error','Activités Marketing');}},error:(error:any)=>{this.activitiesError=error?.error?.message||`Archivage impossible (HTTP ${error?.status||'réseau'}).`;this.popup.notify(this.activitiesError,'error','Activités Marketing');}});
  }

  resetActivityForm(): void {this.activityEditId=null;this.activityForm.reset({centre:this.selectedCentre||'',activity_type:'event',title:'',description:'',starts_at:'',ends_at:'',status:'planned'});}
  private toMysqlDateTime(value: string|null): string|null {return value?(value.length===16?value.replace('T',' ')+':00':value.replace('T',' ')):null;}
  private toInputDateTime(value: string|null): string {return value?value.replace(' ','T').slice(0,16):'';}

  loadReminders(): void {
    this.remindersError = '';
    this.remindersAvailable = false;
    this.service.getMarketingReminders().subscribe({
      next: (res: any) => {
        const data = res?.data || res || [];
        this.reminders = data;
        this.remindersAvailable = true;
      },
      error: (error: any) => {
        this.reminders = [];
        this.remindersAvailable = false;
        this.remindersError = error?.status === 401 ? 'Connectez-vous pour consulter les rappels.'
          : error?.status === 403 ? 'Les rappels ne sont pas attribués à votre centre.'
          : `Chargement des rappels impossible (HTTP ${error?.status || 'réseau'}).`;
      }
    });
  }

  saveCampaign(): void {
    if (!this.apiAuthenticated || !this.campaignMutationsAvailable) {
      this.campaignsError = 'Les modifications des campagnes sont indisponibles pour le moment.';
      return;
    }
    if (this.marketingForm.invalid) {
      this.marketingForm.markAllAsTouched();
      return;
    }

    const payload = this.normalizeCampaign(this.marketingForm.getRawValue() as any);
    const request = this.isEditMode
      ? this.service.updateMarketingCampaign(payload)
      : this.service.addMarketingCampaign(payload);

    request.subscribe({
      next: (response: any) => {
        if (Number(response?.success) !== 1) {
          this.campaignsError = response?.message || 'La campagne n’a pas été enregistrée.';
          this.popup.notify(this.campaignsError, 'error', 'Campagnes Marketing');
          return;
        }
        this.popup.notify(this.isEditMode ? 'Campagne modifiée.' : 'Campagne enregistrée.', 'success', 'Campagnes Marketing');
        this.cancelEdit();
        this.loadCampaigns();
      },
      error: (error: any) => {
        this.campaignsError = error?.error?.message || `Enregistrement impossible (HTTP ${error?.status || 'réseau'}).`;
        this.popup.notify(this.campaignsError, 'error', 'Campagnes Marketing');
      }
    });
  }
  editCampaign(c: MarketingCampaign): void {
    if (!this.apiAuthenticated || !this.campaignMutationsAvailable) return;
    this.isEditMode = true;
    this.marketingForm.patchValue({ ...c } as any);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async deleteCampaign(c: MarketingCampaign): Promise<void> {
    if (!this.apiAuthenticated || !this.campaignMutationsAvailable) return;
    if (!await this.popup.confirm('Cette campagne sera archivee et conservee dans son historique.', 'Archiver la campagne', 'Archiver')) return;

    this.service.deleteMarketingCampaign(c.id, c.centre).subscribe({
      next: (response: any) => {
        if (Number(response?.success) === 1) this.loadCampaigns();
        else { this.campaignsError = response?.message || 'La campagne n’a pas été archivée.'; this.popup.notify(this.campaignsError, 'error', 'Campagnes Marketing'); }
        if (Number(response?.success) === 1) this.popup.notify('Campagne archivée.', 'success', 'Campagnes Marketing');
      },
      error: (error: any) => {
        this.campaignsError = error?.error?.message || `Archivage impossible (HTTP ${error?.status || 'réseau'}).`;
        this.popup.notify(this.campaignsError, 'error', 'Campagnes Marketing');
      }
    });
  }
  cancelEdit(): void {
    this.isEditMode = false;

    this.marketingForm.reset({
      id: null,
      name: '',
      platform: 'Facebook + Instagram',
      centre: 'Tous',
      budget: 0,
      messages_whatsapp: 0,
      messages_messenger: 0,
      messages_instagram: 0,
      patients_booked: 0,
      patients_paid: 0,
      revenue: 0,
      start_date: '',
      end_date: '',
      notes: ''
    });
  }

  totalMessages(c: MarketingCampaign): number | null {
    const values = [c.messages_whatsapp, c.messages_messenger, c.messages_instagram];
    return values.every(v => v !== null) ? values.reduce<number>((sum, v) => sum + (v as number), 0) : null;
  }

campaignRevenue(c: MarketingCampaign): number | null {
  return c.revenue;
}

campaignRevenueAvailable(c: MarketingCampaign): boolean {
  return c.revenue !== null && c.revenue !== undefined && Number.isFinite(Number(c.revenue));
}

get revenueAvailableForFilter(): boolean {
  return this.filteredCampaigns.every(c => this.campaignRevenueAvailable(c));
}

profit(c: MarketingCampaign): number | null {
  return c.revenue === null || c.budget === null ? null : c.revenue - c.budget;
}
profitIsNonnegative(c: MarketingCampaign): boolean { const value = this.profit(c); return value !== null && value >= 0; }
roiIsNonnegative(c: MarketingCampaign): boolean { const value = this.roiPercent(c); return value !== null && value >= 0; }
  costPerMessage(c: MarketingCampaign): number | null {
    const messages = this.totalMessages(c);
    return messages === null || c.budget === null || messages === 0 ? null : c.budget / messages;
  }

  costPerBooked(c: MarketingCampaign): number | null {
    return c.patients_booked === null || c.budget === null || c.patients_booked === 0
      ? null : c.budget / c.patients_booked;
  }

  roiPercent(c: MarketingCampaign): number | null {
    const profit = this.profit(c);
    return profit === null || c.budget === null || c.budget === 0 ? null : (profit / c.budget) * 100;
  }

  get totalBudget(): number | null {
    return this.sumAvailable(this.filteredCampaigns.map(c => c.budget));
  }

  get totalMessagesAll(): number | null {
    return this.sumAvailable(this.filteredCampaigns.map(c => this.totalMessages(c)));
  }

  get totalBooked(): number | null {
    return this.sumAvailable(this.filteredCampaigns.map(c => c.patients_booked));
  }

  get totalPaid(): number | null {
    return this.sumAvailable(this.filteredCampaigns.map(c => c.patients_paid));
  }

get totalRevenue(): number | null {
  return this.sumAvailable(this.filteredCampaigns.map(c => c.revenue));
}

  get totalProfit(): number | null {
    return this.totalRevenue === null || this.totalBudget === null ? null : this.totalRevenue - this.totalBudget;
  }

  get globalRoi(): number | null {
    return this.totalBudget && this.totalProfit !== null ? (this.totalProfit / this.totalBudget) * 100 : null;
  }

  get conversionRate(): number | null {
    return this.totalMessagesAll && this.totalBooked !== null ? (this.totalBooked / this.totalMessagesAll) * 100 : null;
  }

  

  get costPerPatient(): number | null {
    return this.totalBooked && this.totalBudget !== null ? this.totalBudget / this.totalBooked : null;
  }

  get revenuePerPatient(): number | null {
    return this.totalBooked && this.totalRevenue !== null ? this.totalRevenue / this.totalBooked : null;
  }

  private sumAvailable(values: Array<number | null>): number | null {
    if (values.length === 0) return this.campaignsAvailable ? 0 : null;
    return values.length > 0 && values.every(value => value !== null)
      ? values.reduce<number>((sum, value) => sum + (value as number), 0)
      : null;
  }

  daysUntil(dateStr: string): number {
    if (!dateStr) return 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const target = new Date(dateStr);
    target.setHours(0, 0, 0, 0);

    return Math.ceil(
      (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    );
  }

  isReminderSoon(r: MarketingReminder): boolean {
    const days = this.daysUntil(r.next_payment);
    return days >= 0 && days <= Number(r.reminder_days || 14);
  }

  formatMoney(v: number | null | undefined): string {
    return v === null || v === undefined || !Number.isFinite(Number(v)) ? 'Indisponible' : Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
  }

  formatPercent(v: number | null | undefined): string {
    return v === null || v === undefined || !Number.isFinite(Number(v)) ? 'Indisponible' : Number(v).toFixed(1);
  }

  formatHeaderDate(): string {
    return new Date().toLocaleDateString('fr-FR', {
      weekday: 'short',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  private normalizeCampaign(c: any): MarketingCampaign {
    return {
      id: c.id ?? null,
      name: c.name || '',
      platform: c.platform || 'Facebook + Instagram',
      centre: c.centre || c.center || 'Tous',
      budget: this.numericField(c.budget),
      messages_whatsapp: this.numericField(c.messages_whatsapp),
      messages_messenger: this.numericField(c.messages_messenger),
      messages_instagram: this.numericField(c.messages_instagram),
      patients_booked: this.numericField(c.patients_booked),
      patients_paid: this.numericField(c.patients_paid),
      revenue: this.numericField(c.revenue),
      start_date: c.start_date || '',
      end_date: c.end_date || '',
      notes: c.notes || ''
    };
  }

  private numericField(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  loadAdmin(): void {
    this.service.getSignladmin(1).subscribe({
      next: (res: any) => {
        const adminData = Array.isArray(res?.data) ? res.data[0] : (res?.data || res || {});
        this.logo = adminData.logo || '';
        this.photo = adminData.img || adminData.photo || '';
      },
      error: (_err: any) => {
        this.logo = '';
        this.photo = '';
      }
    });
  }


setPeriod(period: 'month' | 'year' | 'custom'): void {
  this.selectedPeriod = period;
}

isCampaignInPeriod(c: MarketingCampaign): boolean {
  const dateStr = c.start_date || c.end_date;
  if (!dateStr) return true;

  const d = new Date(dateStr);
  const today = new Date();

  if (Number.isNaN(d.getTime())) return true;

  if (this.selectedPeriod === 'month') {
    return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
  }

  if (this.selectedPeriod === 'year') {
    return d.getFullYear() === today.getFullYear();
  }

  if (this.selectedPeriod === 'custom') {
    if (!this.customStart || !this.customEnd) return true;

    const start = new Date(this.customStart);
    const end = new Date(this.customEnd);
    end.setHours(23, 59, 59, 999);

    return d >= start && d <= end;
  }

  return true;
}

get filteredCampaigns(): MarketingCampaign[] {
  return this.campaigns.filter(c => this.isCampaignInPeriod(c) && (!this.selectedCentre || c.centre === 'Tous' || c.centre === this.selectedCentre));
}
  
async markReminderPaid(r: any): Promise<void> {
  if (!this.apiAuthenticated || !this.reminderPaymentAvailable) {
    this.remindersError = 'Le paiement de ce rappel est indisponible pour ce compte.';
    this.popup.notify(this.remindersError, 'error', 'Paiement indisponible');
    return;
  }
  if (!await this.popup.confirm('Confirmer le paiement du rappel et calculer sa prochaine échéance ?', 'Confirmer le paiement', 'Marquer payé')) return;

  this.service.payMarketingReminder(r.id).subscribe({
    next: (res: any) => {
      if (Number(res?.success) === 1) {
        this.popup.notify('Rappel mis à jour. Prochaine échéance : ' + res.next_payment, 'success');
        this.loadReminders();
      } else {
        this.popup.notify(res?.message || 'Le paiement du rappel a échoué.', 'error');
      }
    },
    error: (error: any) => this.popup.notify(error?.error?.message || ('Paiement impossible (HTTP ' + (error?.status || 'inconnu') + ').'), 'error')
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
