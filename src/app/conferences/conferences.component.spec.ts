import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ConferencesComponent } from './conferences.component';
import { RouterTestingModule } from '@angular/router/testing';

describe('ConferencesComponent', () => {
  let component: ConferencesComponent;
  let fixture: ComponentFixture<ConferencesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ ConferencesComponent ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ConferencesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
