import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RendezvousComponent } from './rendezvous.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent } from '../testing/admin-layout-stubs';
import { of } from 'rxjs';

describe('RendezvousComponent', () => {
  let component: RendezvousComponent;
  let fixture: ComponentFixture<RendezvousComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ReactiveFormsModule, FormsModule, RouterTestingModule],
      declarations: [ RendezvousComponent, AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent ],
      providers: [{ provide: AppComponent, useValue: { hideHeaderAndFooter: true } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(RendezvousComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the compact agenda on the selected local date when moving across month boundaries', () => {
    component.selectedDate = '2026-12-31';
    component.moveAgendaDay(1);

    expect(component.selectedDate).toBe('2027-01-01');
    expect(component.currentMonthDate.getFullYear()).toBe(2027);
    expect(component.currentMonthDate.getMonth()).toBe(0);
  });

  it('keeps all appointment fields and the four requested statuses editable for a completed appointment', () => {
    component.appointmentUpdateEnabled = true;
    component.openEditModal({
      id: 14, patient_id: 3, patient: 'Amina Ben Salem', text: 'Tunis: Amina Ben Salem',
      center: 'Tunis', date: '2026-11-28', time: '10:00', duration: '80 minutes', status: 'Completed'
    });
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector('.bf-modal form') as HTMLFormElement;
    const patient = form.querySelector<HTMLInputElement>('input[name="text"]')!;
    const center = form.querySelector<HTMLSelectElement>('select[name="center"]')!;
    const status = form.querySelector<HTMLSelectElement>('select[name="status"]')!;
    const date = form.querySelector<HTMLInputElement>('input[name="date"]')!;
    const time = form.querySelector<HTMLInputElement>('input[name="time"]')!;
    const duration = form.querySelector<HTMLSelectElement>('select[name="duration"]')!;
    expect(patient.readOnly).toBeFalse();
    expect(center.disabled).toBeFalse();
    expect(status.disabled).toBeFalse();
    expect(date.disabled).toBeFalse();
    expect(time.disabled).toBeFalse();
    expect(duration.disabled).toBeFalse();
    expect(Array.from(status.options).map(option => option.textContent?.trim())).toEqual(['En attente', 'Confirmé', 'Terminé', 'Annulé']);
    expect(form.textContent).toContain('correction sécurisée');
  });

  it('does not send an ordinary update for a completed appointment when patient or status is changed', async () => {
    component.apiAuthenticated = true;
    component.appointmentUpdateEnabled = true;
    component.openEditModal({
      id: 14, patient_id: 3, patient: 'Amina Ben Salem', text: 'Tunis: Amina Ben Salem',
      center: 'Tunis', date: '2026-11-28', time: '10:00', duration: '80 minutes', status: 'Completed'
    });
    component.selectedPatient = { P_id: 8, P_nom: 'Sara', P_prenom: 'Ali', P_region: 'Sousse' };
    component.formData.text = 'Sara Ali';
    component.formData.center = 'Sousse';
    component.formData.status = 'Pending';
    const confirm = spyOn((component as any).popup, 'confirm').and.resolveTo(true);
    const update = spyOn((component as any).service, 'updateEvent');
    const notify = spyOn((component as any).popup, 'notify');

    await component.saveAppointment();

    expect(confirm).toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(jasmine.stringContaining('ne fournit pas de correction sécurisée'), 'error', 'Correction sécurisée requise');
  });

  it('uses the dedicated idempotent session validation when changing a pending appointment to completed', async () => {
    component.apiAuthenticated = true;
    component.appointmentUpdateEnabled = true;
    component.sessionValidationEnabled = true;
    component.sessionCutoverEventId = 10;
    component.openEditModal({
      id: 14, patient_id: 3, patient: 'Amina Ben Salem', text: 'Tunis: Amina Ben Salem',
      center: 'Tunis', date: '2026-11-28', time: '10:00', duration: '80 minutes', status: 'Pending'
    });
    component.formData.status = 'Completed';
    spyOn((component as any).popup, 'confirm').and.resolveTo(true);
    const update = spyOn((component as any).service, 'updateEvent');
    const complete = spyOn((component as any).service, 'completeEvent').and.returnValue(of({ success: 1, duplicate: true }));

    await component.saveAppointment();

    expect(update).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith(14);
  });
});
