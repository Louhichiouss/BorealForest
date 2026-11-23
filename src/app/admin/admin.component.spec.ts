import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AdminComponent } from './admin.component';
import { AppComponent } from '../app.component';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent } from '../testing/admin-layout-stubs';

describe('AdminComponent', () => {
  let component: AdminComponent;
  let fixture: ComponentFixture<AdminComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, HttpClientTestingModule, FormsModule],
      declarations: [ AdminComponent, AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdminComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows optional operational metrics as unavailable when schema data is absent', () => {
    component.moduleMetrics = {
      packs: { available: false, count: null, by_status: [] },
      rfid_cards: { available: true, count: 0, active_count: 0 }
    };

    expect(component.moduleCount('packs')).toBe('Indisponible');
    expect(component.moduleCount('rfid_cards')).toBe('0');
  });

  it('formats confirmed transfer amount only when its metric is available', () => {
    component.moduleMetrics = { transfers: { available: false, confirmed_amounts: null } };
    expect(component.transferIncomingAmount()).toBe('Indisponible');

    component.moduleMetrics = { transfers: { available: true, confirmed_amounts: { incoming: 0 } } };
    expect(component.transferIncomingAmount()).toBe(component.formatMoney(0));
  });
});
