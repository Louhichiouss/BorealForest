import { TestBed } from '@angular/core/testing';
import { PrescriptionOcrService } from './prescription-ocr.service';

describe('PrescriptionOcrService extraction safety', () => {
  let service: PrescriptionOcrService;
  beforeEach(() => { TestBed.configureTestingModule({}); service = TestBed.inject(PrescriptionOcrService); });

  it('extracts only explicitly labelled French fields and never invents counters', () => {
    const parsed = service.parseText([
      'Prénom patient: Lina', 'Nom patient: Test', 'Téléphone patient: +216 26 123 456',
      'Dr. Sami Test', 'Spécialité: Pneumologie', 'Tél fixe: 71 234 567', 'Mobile: 26 112 233', 'Fax: 71 765 432',
      'Adresse cabinet: Avenue de Test', 'Date prescription: 02/03/2025',
      '5 séances prescrites', 'Indication: contrôle médical'
    ].join('\n'));
    expect(parsed.patientFirstName).toBe('Lina');
    expect(parsed.patientLastName).toBe('Test');
    expect(parsed.patientPhone).toBe('21626123456');
    expect(parsed.doctorFirstName).toBe('Sami');
    expect(parsed.doctorLastName).toBe('Test');
    expect(parsed.doctorSpecialty).toBe('Pneumologie');
    expect(parsed.doctorPhone).toBe('71234567');
    expect(parsed.doctorMobile).toBe('26112233');
    expect(parsed.doctorFax).toBe('71765432');
    expect(parsed.prescriptionDate).toBe('2025-03-02');
    expect(parsed.prescribedSessions).toBe('5');
    expect(parsed.indication).toBe('contrôle médical');
    expect('P_n' in parsed).toBeFalse();
    expect('P_nbs' in parsed).toBeFalse();
  });

  it('normalizes Arabic-Indic digits but leaves unlabelled contact data and absent fields empty', () => {
    const parsed = service.parseText('تاريخ الوصفة: ٠٢/٠٣/٢٠٢٥\n٠٥ جلسات\n71234567');
    expect(parsed.prescriptionDate).toBe('2025-03-02');
    expect(parsed.prescribedSessions).toBe('05');
    expect(parsed.patientPhone).toBe('');
    expect(parsed.doctorPhone).toBe('');
    expect(parsed.patientFirstName).toBe('');
    expect(parsed.doctorEmail).toBe('');
  });

  it('splits a full name written on a single “Nom patient” line without treating a family-name field as a first name', () => {
    const complete = service.parseText('Nom patient: Lina Test');
    expect(complete.patientFirstName).toBe('Lina');
    expect(complete.patientLastName).toBe('Test');

    const surnameOnly = service.parseText('Nom de famille: Test');
    expect(surnameOnly.patientFirstName).toBe('');
    expect(surnameOnly.patientLastName).toBe('Test');
  });

  it('extracts patient names when OCR substitutes a period for the label colon', () => {
    const parsed = service.parseText('Nom patient. Lina Test');
    expect(parsed.patientFirstName).toBe('Lina');
    expect(parsed.patientLastName).toBe('Test');
  });

  it('rejects impossible dates rather than coercing them', () => {
    expect(service.parseText('Date prescription: 31/02/2025').prescriptionDate).toBe('');
  });

  it('runs the browser OCR worker against a synthetic, anonymized French page using local assets', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 480;
    const context = canvas.getContext('2d');
    expect(context).not.toBeNull();
    if (!context) return;
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#111111'; context.font = '48px Arial'; context.textBaseline = 'top';
    context.fillText('Ordonnance', 70, 35);
    context.fillText('Prénom patient: Lina', 70, 115);
    context.fillText('Nom patient: Test', 70, 185);
    context.fillText('Date prescription: 02/03/2025', 70, 255);
    let lastProgress = 0;
    const result = await service.recognize(canvas, value => lastProgress = value);
    expect(result.text.toLocaleLowerCase('fr')).toContain('patient');
    expect(result.draft.patientFirstName.toLocaleLowerCase('fr')).toContain('lina');
    expect(result.draft.prescriptionDate).toBe('2025-03-02');
    expect(result.draft.confidence).toBeGreaterThan(0);
    expect(lastProgress).toBe(100);
  }, 45000);
});
