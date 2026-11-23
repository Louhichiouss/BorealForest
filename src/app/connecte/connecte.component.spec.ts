import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ConnecteComponent } from './connecte.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ReactiveFormsModule } from '@angular/forms';

describe('ConnecteComponent', () => {
  let component: ConnecteComponent;
  let fixture: ComponentFixture<ConnecteComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ReactiveFormsModule],
      declarations: [ ConnecteComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ConnecteComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
