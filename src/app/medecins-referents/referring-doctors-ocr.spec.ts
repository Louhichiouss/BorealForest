import { ReferringDoctorsComponent } from './referring-doctors.component';
import { PrescriptionOcrHandoffService } from '../shared/prescription-ocr-handoff.service';
import { PrescriptionOcrApplied } from '../shared/prescription-ocr.component';
import { of } from 'rxjs';

describe('ReferringDoctorsComponent OCR review', () => {
  let component: ReferringDoctorsComponent;
  const ocrEvent = (): PrescriptionOcrApplied => ({
    draft: {
      patientFirstName: 'Lina', patientLastName: 'Test', patientPhone: '26123456', patientBirthDate: '', patientAge: '',
      doctorFirstName: 'Sami', doctorLastName: 'Test', doctorSpecialty: 'Pneumologie', doctorPhone: '71234567', doctorMobile: '26112233',
      doctorFax: '', doctorAddress: 'Avenue Test', doctorEmail: 'doctor@example.test', doctorRegistration: '12345', prescriptionDate: '2026-12-01',
      prescribedSessions: '5', indication: '', rawText: 'données anonymisées de test', confidence: 93, fieldConfidence: {}
    }, file: new File(['anonymized'], 'test.png', { type: 'image/png' }), selectedFields: ['doctorLastName', 'doctorSpecialty', 'doctorPhone', 'doctorMobile', 'doctorAddress', 'patientFirstName', 'patientLastName', 'prescriptionDate'], attachSourceDocument: false, patientId: null, doctorId: null
  });

  beforeEach(() => {
    component = new ReferringDoctorsComponent({} as any, {} as any, { navigate: jasmine.createSpy('navigate') } as any, new PrescriptionOcrHandoffService());
  });

  it('prefers the linked patient record name over the historical text snapshot', () => {
    const normalized = (component as any).normalizeReferral({ id: 1, patient_id: 42, patient_first_name: 'Old', patient_last_name: 'Snapshot', linked_patient_first_name: 'Lina', linked_patient_last_name: 'Test' });
    expect(normalized.patient_first_name).toBe('Lina');
    expect(normalized.patient_last_name).toBe('Test');
  });

  it('prefills the doctor form but leaves existing values unchanged without explicit replacement', () => {
    component.activeModal = 'doctor-form';
    component.doctorDraft = { first_name: 'Existing', last_name: '', specialty: '', phone: '', whatsapp: '', email: '', address: '', establishment: '', city: '', centre: 'Tunis', status: 'active', notes: '' };
    component.onOcrApplied(ocrEvent());
    expect(component.doctorDraft.first_name).toBe('Existing');
    expect(component.doctorDraft.last_name).toBe('Test');
    expect(component.doctorDraft.specialty).toBe('Pneumologie');
    expect(component.doctorDraft.phone).toBe('71234567');
  });

  it('requires manual candidate selection before setting the patient centre or doctor relation', () => {
    component.activeModal = 'referral-form';
    component.referralDraft = { patient_first_name: '', patient_last_name: '', doctor_id: null, referral_date: '', centre: 'Tunis', notes: '' };
    component.onOcrApplied(ocrEvent());
    expect(component.referralDraft.patient_first_name).toBe('Lina');
    expect(component.referralDraft.patient_last_name).toBe('Test');
    expect(component.referralDraft.centre).toBe('Tunis');
    expect(component.referralDraft.doctor_id).toBeNull();
  });

  it('uses the centre only after a user-selected patient candidate and sets only a user-selected doctor id', () => {
    component.activeModal = 'referral-form';
    component.referralDraft = { patient_first_name: '', patient_last_name: '', doctor_id: null, referral_date: '', centre: 'Tunis', notes: '' };
    component.ocrPatientCandidates = [{ P_id: 55, P_nom: 'Test', P_prenom: 'Lina', P_region: 'Sfax' }];
    const event = { ...ocrEvent(), patientId: 55, doctorId: 8 };
    component.doctorOptions = [{ id: 8, first_name: 'Sami', last_name: 'Test', specialty: '', phone: '', whatsapp: '', email: '', address: '', establishment: '', city: '', centre: 'Sfax', status: 'active', notes: '', last_referral_date: null }];
    component.onOcrApplied(event);
    expect(component.referralDraft.centre).toBe('Sfax');
    expect(component.referralDraft.doctor_id).toBe(8);
    expect(component.referralDraft.patient_id).toBe(55);
    expect(component.referralAssociationConfirmed).toBeFalse();
  });

  it('prefills a doctor from a scanned stamp without requiring or creating a patient referral', () => {
    component.activeModal = 'doctor-form';
    component.doctorDraft = { first_name: '', last_name: '', specialty: '', phone: '', whatsapp: '', email: '', address: '', establishment: '', city: '', centre: 'Tunis', status: 'active', notes: '' };
    component.onOcrApplied(ocrEvent());
    expect(component.doctorDraft.last_name).toBe('Test');
    expect(component.doctorDraft.specialty).toBe('Pneumologie');
    expect(component.referralDraft.patient_first_name).toBe('');
    expect(component.referralDraft.patient_last_name).toBe('');
    expect(component.referralDraft.doctor_id).toBeNull();
  });

  it('allows an unlinked text-only referral without counting it as a confirmed patient association', () => {
    const api = (component as any).api;
    api.createReferral = jasmine.createSpy('createReferral').and.returnValue(of({ success: 1 }));
    api.listDoctors = jasmine.createSpy('listDoctors').and.returnValue(of({ success: 1, data: [] }));
    api.stats = jasmine.createSpy('stats').and.returnValue(of({ success: 1, data: {} }));
    api.listReferrals = jasmine.createSpy('listReferrals').and.returnValue(of({ success: 1, data: [] }));
    component.referralDraft = { patient_first_name: 'Lina', patient_last_name: 'Test', doctor_id: 8, referral_date: '2026-12-01', centre: 'Tunis', notes: '', patient_id: null };
    component.doctorOptions = [{ id: 8, first_name: 'Sami', last_name: 'Test', specialty: '', phone: '', whatsapp: '', email: '', address: '', establishment: '', city: '', centre: 'Tunis', status: 'active', notes: '', last_referral_date: null }];
    component.referralAssociationConfirmed = false;
    component.saveReferral();
    expect(api.createReferral).toHaveBeenCalled();
    expect(api.createReferral.calls.mostRecent().args[0].patient_id).toBeNull();
    expect(api.createReferral.calls.mostRecent().args[0].patient_link_confirmed).toBeFalse();
  });

  it('sends the selected patient id only after explicit confirmation', () => {
    const api = (component as any).api;
    api.createReferral = jasmine.createSpy('createReferral').and.returnValue(of({ success: 1 }));
    api.listDoctors = jasmine.createSpy('listDoctors').and.returnValue(of({ success: 1, data: [] }));
    api.stats = jasmine.createSpy('stats').and.returnValue(of({ success: 1, data: {} }));
    component.referralDraft = { patient_first_name: 'Lina', patient_last_name: 'Test', doctor_id: 8, referral_date: '2026-12-01', centre: 'Tunis', notes: '', patient_id: 55 };
    component.referralAssociationConfirmed = true;
    component.saveReferral();
    expect(api.createReferral.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ patient_id: 55, patient_link_confirmed: true }));
  });
});
