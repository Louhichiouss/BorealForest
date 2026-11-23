import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PinterfaceComponent } from './pinterface.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { AdminLayoutStubComponent, OhbBannerStubComponent } from '../testing/admin-layout-stubs';

describe('PinterfaceComponent', () => {
  let component: PinterfaceComponent;
  let fixture: ComponentFixture<PinterfaceComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule, ReactiveFormsModule],
      declarations: [ PinterfaceComponent, AdminLayoutStubComponent, OhbBannerStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PinterfaceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
