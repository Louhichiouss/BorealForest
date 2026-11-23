import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ContactNousComponent } from './contact-nous.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';

describe('ContactNousComponent', () => {
  let component: ContactNousComponent;
  let fixture: ComponentFixture<ContactNousComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ReactiveFormsModule, RouterTestingModule],
      declarations: [ ContactNousComponent ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ContactNousComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
