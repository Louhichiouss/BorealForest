import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RecetteComponent } from './recette.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent } from '../testing/admin-layout-stubs';

describe('RecetteComponent', () => {
  let component: RecetteComponent;
  let fixture: ComponentFixture<RecetteComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, FormsModule],
      declarations: [ RecetteComponent, AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(RecetteComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
