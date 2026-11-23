import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SeancesComponent } from './seances.component';
import { RouterTestingModule } from '@angular/router/testing';

describe('SeancesComponent', () => {
  let component: SeancesComponent;
  let fixture: ComponentFixture<SeancesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ SeancesComponent ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SeancesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
