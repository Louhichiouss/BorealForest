import { resolvePrescriptionOcrFields } from './prescription-ocr-hybrid';

describe('prescription OCR multi-engine field arbitration', () => {
  const candidate = (value: string, engine: 'tesseract' | 'paddle-fr' | 'trocr-fr', confidence: number) => ({
    field: 'patientName', value, engine, zone: 'handwriting' as const,
    transform: 'original' as const, explicitlyLabelled: true, confidence
  });

  it('keeps disagreeing OCR values unresolved even when one engine reports higher confidence', () => {
    const result = resolvePrescriptionOcrFields([
      candidate('Lina Test', 'paddle-fr', 53),
      candidate('Lima Test', 'tesseract', 99)
    ])[0];
    expect(result.proposedValue).toBeNull();
    expect(result.ambiguous).toBeTrue();
    expect(result.candidates.length).toBe(2);
  });

  it('proposes a corroborated name while retaining every engine candidate for review', () => {
    const result = resolvePrescriptionOcrFields([
      candidate('Lina Test', 'paddle-fr', 52),
      candidate('Lina-Test', 'tesseract', 48),
      candidate('Lina Test', 'trocr-fr', 40)
    ])[0];
    expect(result.proposedValue).toBe('Lina Test');
    expect(result.corroborated).toBeTrue();
    expect(result.ambiguous).toBeFalse();
    expect(result.supportingEngines.length).toBe(3);
  });

  it('does not create a candidate when all engines return an empty field', () => {
    expect(resolvePrescriptionOcrFields([candidate('', 'tesseract', 0)])).toEqual([]);
  });
});
