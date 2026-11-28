import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';

import { PatientComponent } from './patient.component';
import { AppComponent } from '../app.component';
import { ServiceService } from '../model/service.service';

describe('PatientComponent', () => {
  let component: PatientComponent;
  let fixture: ComponentFixture<PatientComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ PatientComponent ],
      imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterTestingModule],
      providers: [
        { provide: AppComponent, useValue: { hideHeaderAndFooter: false } },
        { provide: ServiceService, useValue: {} }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PatientComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the selected treatment fields even when write capabilities are unavailable', () => {
    component.showFormModal = true;
    component.patientCreateEnabled = false;
    component.apiAuthenticated = true;
    component.apiRole = 'medical';
    fixture.detectChanges();

    const choose = (mode: 'none' | 'single' | 'pack') => {
      const radio: HTMLInputElement = fixture.nativeElement.querySelector(`.treatment-choice input[value="${mode}"]`);
      expect(radio).withContext(`radio ${mode} should be rendered`).not.toBeNull();
      expect(radio.disabled).withContext(`radio ${mode} should stay interactive`).toBeFalse();
      const card: HTMLLabelElement = radio.closest('label')!;
      card.click();
      fixture.detectChanges();
      expect(card.classList.contains('selected')).toBeTrue();
      expect(radio.checked).toBeTrue();
    };

    choose('single');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('single');
    expect(fixture.nativeElement.textContent).toContain('Nombre de séances');
    expect(fixture.nativeElement.textContent).toContain('Séances effectuées');
    expect(fixture.nativeElement.textContent).toContain('Séances restantes');
    expect(fixture.nativeElement.textContent).toContain('Prix unitaire');
    expect(fixture.nativeElement.textContent).toContain('Prix total calculé');
    expect(fixture.nativeElement.textContent).toContain('Montant payé');
    expect(fixture.nativeElement.textContent).toContain('Reste à payer');
    expect(fixture.nativeElement.textContent).toContain('Date de début');
    expect(fixture.nativeElement.textContent).toContain('Première séance prévue');
    expect(fixture.nativeElement.textContent).toContain('Date de fin');
    expect(fixture.nativeElement.textContent).toContain('Carte RFID (facultative)');

    choose('pack');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('pack');
    expect(fixture.nativeElement.textContent).toContain('Nom du pack');
    expect(fixture.nativeElement.textContent).toContain('Nombre de séances');
    expect(fixture.nativeElement.textContent).toContain('Séances effectuées');
    expect(fixture.nativeElement.textContent).toContain('Séances restantes');
    expect(fixture.nativeElement.textContent).toContain('Prix global du pack');
    expect(fixture.nativeElement.textContent).toContain('Montant payé');
    expect(fixture.nativeElement.textContent).toContain('Reste à payer');
    expect(fixture.nativeElement.textContent).toContain('Date de début');
    expect(fixture.nativeElement.textContent).toContain('Première séance prévue');
    expect(fixture.nativeElement.textContent).toContain('Date de fin');
    expect(fixture.nativeElement.textContent).toContain('Carte RFID (facultative)');
    expect(fixture.nativeElement.querySelector('.patient-form-footer button[type="submit"]')?.disabled).toBeTrue();

    choose('none');
    expect(component.patientForm.get('treatment_mode')?.value).toBe('none');
    expect(fixture.nativeElement.textContent).not.toContain('Nom du pack');
  });

  it('blocks a historical counter correction when completed exceeds assigned', () => {
    component.apiAuthenticated = true;
    component.apiRole = 'admin';
    component.patientUpdateEnabled = true;
    component.historicalCountersUpdateEnabled = true;
    component.isEditMode = true;
    component.selectedPatient = { P_id: 42, P_nbs: 1, P_n: 2 };
    (component.patientForm as any).patchValue({
      P_id: 42, P_nom: 'Test', P_prenom: 'Patient', P_tel: '20123456',
      P_email: 'test@example.test', P_region: 'Tunis', P_sexe: 'Autre', P_c: 'Cancer',
      P_nbs: 3, P_n: 2
    });

    component.savePatient();

    expect(component.saveError).toContain('ne peuvent pas dépasser');
  });

  it('does not expose historical counter correction to a non-admin role', () => {
    component.apiRole = 'medical';
    component.historicalCountersUpdateEnabled = false;
    component.isEditMode = true;
    component.patientUpdateEnabled = true;

    (component as any).syncMutationFormControls();

    expect(component.patientForm.get('P_nbs')?.disabled).toBeTrue();
    expect(component.patientForm.get('P_n')?.disabled).toBeTrue();
  });
});
