import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SommeilEnergieComponent } from './sommeil-energie.component';
import { RouterTestingModule } from '@angular/router/testing';

describe('SommeilEnergieComponent', () => {
  let component: SommeilEnergieComponent;
  let fixture: ComponentFixture<SommeilEnergieComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ SommeilEnergieComponent ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SommeilEnergieComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
