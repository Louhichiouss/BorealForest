import { TestBed } from '@angular/core/testing';
import { PrescriptionOcrService } from './prescription-ocr.service';
import { enhanceOcrCanvas } from './prescription-ocr-engine';

function syntheticPrescription(lines: string[], options: { font?: string; ink?: string; rotation?: number; background?: boolean } = {}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1500; canvas.height = 760;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  context.fillStyle = '#f8f7f2'; context.fillRect(0, 0, canvas.width, canvas.height);
  if (options.background) {
    context.strokeStyle = '#e6e1d8'; context.lineWidth = 2;
    for (let y = 100; y < canvas.height; y += 95) { context.beginPath(); context.moveTo(35, y); context.lineTo(canvas.width - 35, y); context.stroke(); }
  }
  context.save(); context.translate(80, 70); context.rotate(options.rotation || 0);
  context.fillStyle = options.ink || '#172536'; context.textBaseline = 'top';
  lines.forEach((line, index) => {
    context.save();
    if (/Segoe Script|cursive/i.test(options.font || '')) context.rotate((index % 2 ? -1 : 1) * .018);
    context.font = `${/Segoe Script|cursive/i.test(options.font || '') ? 'italic ' : ''}42px ${options.font || 'Arial'}`;
    context.fillText(line, 0, index * 94, 1320);
    context.restore();
  });
  context.restore();
  return canvas;
}

function characterErrorRate(expected: string, actual: string): number {
  const clean = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '').toLocaleLowerCase();
  const a = clean(expected); const b = clean(actual);
  if (!a.length) return b.length ? 1 : 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = old;
    }
  }
  return row[b.length] / a.length;
}

function syntheticDoctorStamp(): HTMLCanvasElement {
  const canvas = syntheticPrescription(['ORDONNANCE', 'Nom patient: Lina Test', 'Date prescription: 02/03/2025'], { font: 'Arial', background: true, rotation: -.01 });
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  context.save(); context.strokeStyle = '#244f83'; context.fillStyle = '#244f83'; context.lineWidth = 5;
  context.beginPath(); context.ellipse(1090, 545, 285, 126, -.08, 0, Math.PI * 2); context.stroke();
  context.font = 'bold 30px Arial'; context.textAlign = 'center'; context.fillText('Dr Sami Test', 1090, 490);
  context.font = '25px Arial'; context.fillText('Spécialité: Pneumologie', 1090, 530); context.fillText('Tél: 71 234 567', 1090, 570);
  context.restore(); return canvas;
}

describe('Prescription OCR synthetic benchmark (local assets, no API)', () => {
  let service: PrescriptionOcrService;
  beforeEach(() => { TestBed.configureTestingModule({}); service = TestBed.inject(PrescriptionOcrService); });

  it('measures printed, phone-photo and cursive-style fictional pages without persisting files', async () => {
    const groundTruth = [
      'Ordonnance Dr Sami Test Nom patient Lina Test Date prescription 02 03 2025 5 seances',
      'Ordonnance Dr Sami Test Nom patient Lina Test Date prescription 02 03 2025 5 seances',
      'Ordonnance Dr Sami Test Nom patient Lina Test Date prescription 02 03 2025 5 seances'
    ];
    const documents = [
      syntheticPrescription(['ORDONNANCE', 'Dr Sami Test', 'Nom patient: Lina Test', 'Date prescription: 02/03/2025', '5 séances'], { font: 'Arial' }),
      syntheticPrescription(['ORDONNANCE', 'Dr Sami Test', 'Nom patient: Lina Test', 'Date prescription: 02/03/2025', '5 séances'], { font: 'Arial', ink: '#737b82', rotation: -.018, background: true }),
      syntheticPrescription(['Ordonnance', 'Dr Sami Test', 'Nom patient: Lina Test', 'Date prescription: 02/03/2025', '5 séances'], { font: 'Segoe Script, cursive', ink: '#536e96', rotation: .012 })
    ];
    const labels = ['printed-clean', 'printed-photo-like', 'cursive-font-proxy'];
    const measurements: Array<{ sample: string; cer: number; confidence: number; milliseconds: number; output: string }> = [];
    for (let index = 0; index < documents.length; index++) {
      const started = performance.now();
      const result = await service.recognize(documents[index], () => undefined);
      measurements.push({ sample: labels[index], cer: Number(characterErrorRate(groundTruth[index], result.text).toFixed(3)), confidence: result.confidence, milliseconds: Math.round(performance.now() - started), output: result.text.replace(/\s+/g, ' ').slice(0, 180) });
    }
    console.log('LOCAL_OCR_SYNTHETIC_BENCHMARK', JSON.stringify(measurements));
    expect(measurements.length).toBe(3);
    expect(measurements.every(row => Number.isFinite(row.cer) && row.confidence >= 0 && row.confidence <= 100)).toBeTrue();
  }, 90000);

  it('exercises Arabic text recognition locally on a fictional stamp and prescription line', async () => {
    const canvas = syntheticPrescription(['وصفة طبية', 'الدكتور سامي اختبار', 'اسم المريض: لينا اختبار', '٥ جلسات'], { font: 'Arial' });
    const result = await service.recognize(canvas, () => undefined);
    const engine = (service as any).engine;
    const worker = await (engine as any).getWorker();
    await worker.reinitialize('ara');
    await worker.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '300', preserve_interword_spaces: '1' });
    const arabicOnly = await worker.recognize(enhanceOcrCanvas(canvas), {}, { blocks: true });
    await worker.reinitialize('fra+ara');
    console.log('LOCAL_OCR_ARABIC_ONLY_COMPARE', JSON.stringify({ text: arabicOnly.data.text, confidence: arabicOnly.data.confidence, lines: (arabicOnly.data as any).blocks?.flatMap((block: any) => block.paragraphs?.flatMap((paragraph: any) => paragraph.lines?.map((line: any) => ({ text: line.text, words: line.words?.map((word: any) => word.text), confidence: line.confidence })))) }));
    console.log('LOCAL_OCR_ARABIC_SYNTHETIC', JSON.stringify({ confidence: result.confidence, text: result.text.replace(/\s+/g, ' ').slice(0, 180), fields: { doctorFirstName: result.draft.doctorFirstName, doctorLastName: result.draft.doctorLastName, patientFirstName: result.draft.patientFirstName, patientLastName: result.draft.patientLastName, prescribedSessions: result.draft.prescribedSessions } }));
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.draft.doctorFirstName).toBe('سامي');
    expect(result.draft.doctorLastName).toBe('اختبار');
    expect(result.draft.patientFirstName).toBe('لينا');
    expect(result.draft.patientLastName).toBe('اختبار');
    expect(result.draft.prescribedSessions).toBe('');
  }, 45000);

  it('recognizes the name, specialty and phone in a fictional blue physician stamp on a tilted page', async () => {
    const result = await service.recognize(syntheticDoctorStamp(), () => undefined);
    console.log('LOCAL_OCR_SYNTHETIC_STAMP', JSON.stringify({ confidence: result.confidence, text: result.text.replace(/\s+/g, ' ').slice(0, 220), doctorName: `${result.draft.doctorFirstName} ${result.draft.doctorLastName}`.trim(), specialty: result.draft.doctorSpecialty, phone: result.draft.doctorPhone }));
    expect(result.text.toLocaleLowerCase('fr')).toContain('sami');
    expect(result.text.toLocaleLowerCase('fr')).toContain('pneumologie');
    expect(result.text.replace(/\D/g, '')).toContain('71234567');
    expect(result.draft.doctorSpecialty).toBe('Pneumologie');
  }, 45000);
});
