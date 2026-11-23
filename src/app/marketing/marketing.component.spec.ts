import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MarketingComponent } from './marketing.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { AdminLayoutStubComponent, OhbBannerStubComponent } from '../testing/admin-layout-stubs';

describe('MarketingComponent', () => {
  let component: MarketingComponent;
  let fixture: ComponentFixture<MarketingComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ReactiveFormsModule],
      declarations: [ MarketingComponent, AdminLayoutStubComponent, OhbBannerStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MarketingComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('does not turn unavailable campaign values into zeroes', () => {
    component.campaigns = [(component as any).normalizeCampaign({
      id: 1, name: 'Campaign', platform: 'Facebook', centre: 'Tunis', budget: 100,
      messages_whatsapp: null, messages_messenger: null, messages_instagram: null,
      patients_booked: null, patients_paid: null, revenue: null,
      start_date: '2026-11-01', end_date: '2026-11-30'
    })];
    component.campaignsAvailable = true;

    expect(component.totalMessagesAll).toBeNull();
    expect(component.totalBooked).toBeNull();
    expect(component.totalRevenue).toBeNull();
    expect(component.profit(component.campaigns[0])).toBeNull();
    expect(component.formatMoney(null)).toBe('Indisponible');
  });

  it('preserves a real zero as a measured value', () => {
    const campaign = (component as any).normalizeCampaign({
      budget: 0, messages_whatsapp: 0, messages_messenger: 0, messages_instagram: 0,
      patients_booked: 0, patients_paid: 0, revenue: 0,
      start_date: '2026-11-01', end_date: '2026-11-30'
    });
    component.campaigns = [campaign];
    component.campaignsAvailable = true;

    expect(component.totalMessages(campaign)).toBe(0);
    expect(component.campaignRevenueAvailable(campaign)).toBeTrue();
    expect(component.profit(campaign)).toBe(0);
    expect(component.formatMoney(component.totalBudget)).toBe('0.000');
  });
});
