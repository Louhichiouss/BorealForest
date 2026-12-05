import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RendezvousComponent } from './rendezvous.component';
import { AppComponent } from '../app.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { AdminLayoutStubComponent, OhbBannerStubComponent, KpiIconStubComponent } from '../testing/admin-layout-stubs';
import { of, throwError } from 'rxjs';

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
    component.appointmentsCorrectEnabled = true;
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
    expect(form.textContent).not.toContain('correction sécurisée');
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

    expect(confirm).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalled();
  });

  it('uses the dedicated correction endpoint for historical appointments without an Admin role gate', async () => {
    component.apiAuthenticated = true;
    component.appointmentUpdateEnabled = false;
    component.appointmentsCorrectEnabled = true;
    component.openEditModal({
      id: 24, patient_id: 3, patient: 'Amina Ben Salem', text: 'Tunis: Amina Ben Salem',
      center: 'Tunis', date: '2026-11-28', time: '10:00', duration: '80 minutes', status: 'Completed', correction_version: 2
    });
    component.formData.status = 'Pending';
    const confirm = spyOn((component as any).popup, 'confirm').and.resolveTo(true);
    spyOn(component as any, 'loadEvents');
    const changed = spyOn((component as any).service, 'notifyPatientDataChanged');
    const correct = spyOn((component as any).service, 'correctAppointment').and.returnValue(of({ success: 1, message: 'Correction appliquée' }));

    expect(component.canEditAppointment({ status: 'Completed' })).toBeTrue();
    expect(component.needsAppointmentCorrection).toBeTrue();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[name="correctionReason"]')).toBeNull();
    await component.saveAppointment();

    expect(correct).toHaveBeenCalledTimes(1);
    const payload: any = correct.calls.mostRecent().args[0];
    expect(payload).toEqual(jasmine.objectContaining({
      id: 24, patient_id: 3, centre: 'Tunis', start: '2026-11-28 10:00:00', end: '2026-11-28 11:20:00',
      status: 'Pending', reason: 'Modification du rendez-vous', expected_version: 2
    }));
    expect(confirm).not.toHaveBeenCalled();
    expect(payload.request_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(changed).toHaveBeenCalled();
    expect(component.showModal).toBeFalse();
  });

  it('reuses the request id when retrying an identical failed correction', async () => {
    component.apiAuthenticated = true;
    component.appointmentsCorrectEnabled = true;
    component.openEditModal({
      id: 25, patient_id: 4, patient: 'Sonia Dridi', text: 'Sousse: Sonia Dridi',
      center: 'Sousse', date: '2026-11-28', time: '11:00', duration: '60 minutes', status: 'Cancelled', correction_version: 1
    });
    component.formData.status = 'Pending';
    const confirm = spyOn((component as any).popup, 'confirm').and.resolveTo(true);
    spyOn(component as any, 'loadEvents');
    const correct = spyOn((component as any).service, 'correctAppointment')
      .and.returnValues(throwError(() => ({ status: 503, error: { message: 'Indisponible' } })), of({ success: 1 }));

    await component.saveAppointment();
    const firstRequestId = (correct.calls.first().args[0] as any).request_id;
    expect(component.showModal).toBeTrue();
    await component.saveAppointment();

    expect(correct.calls.count()).toBe(2);
    expect(confirm).not.toHaveBeenCalled();
    expect((correct.calls.mostRecent().args[0] as any).request_id).toBe(firstRequestId);
    expect(component.showModal).toBeFalse();
  });

  it('keeps the linked patient id and sends a version-zero correction for a legacy appointment', async () => {
    component.appointmentUpdateEnabled = false;
    component.appointmentsCorrectEnabled = true;
    const event = {
      id: 26, patient_id: 17, patient: 'Nour Ben Ali', text: 'Tunis: Nour Ben Ali',
      center: 'Tunis', date: '2025-03-15', time: '09:30', duration: '60 minutes', status: 'Pending'
    };
    component.openEditModal(event);
    component.formData.time = '10:00';
    expect(component.selectedPatient?.P_id).toBe(17);
    expect(component.formData.patient_id).toBe(17);
    expect(component.canEditAppointment(event)).toBeTrue();
    const correct = spyOn((component as any).service, 'correctAppointment').and.returnValue(of({ success: 1 }));
    spyOn(component as any, 'loadEvents');

    await component.saveAppointment();

    const payload: any = correct.calls.mostRecent().args[0];
    expect(payload.patient_id).toBe(17);
    expect(payload.expected_version).toBe(0);
    expect(payload.reason).toBe('Modification du rendez-vous');
    expect(payload.request_id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(component.showModal).toBeFalse();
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
