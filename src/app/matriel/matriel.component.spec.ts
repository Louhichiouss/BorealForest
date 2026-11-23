import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MatrielComponent } from './matriel.component';
import { AppComponent } from '../app.component';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { AdminLayoutStubComponent, OhbBannerStubComponent } from '../testing/admin-layout-stubs';
import { ReactiveFormsModule } from '@angular/forms';

describe('MatrielComponent', () => {
  let component: MatrielComponent;
  let fixture: ComponentFixture<MatrielComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, HttpClientTestingModule, ReactiveFormsModule],
      declarations: [ MatrielComponent, AdminLayoutStubComponent, OhbBannerStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MatrielComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
