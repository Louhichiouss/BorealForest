import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DepenseComponent } from './depense.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent } from '../testing/admin-layout-stubs';

describe('DepenseComponent', () => {
  let component: DepenseComponent;
  let fixture: ComponentFixture<DepenseComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, FormsModule],
      declarations: [ DepenseComponent, AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(DepenseComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
