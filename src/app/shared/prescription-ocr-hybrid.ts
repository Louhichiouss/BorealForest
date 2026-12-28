export type PrescriptionOcrEngineId = 'tesseract' | 'paddle-fr' | 'paddle-ar' | 'trocr-fr' | 'artrocr';
export type PrescriptionOcrZone = 'page' | 'header' | 'body' | 'handwriting' | 'stamp' | 'footer' | 'unknown';
export type PrescriptionOcrTransform = 'original' | 'deskewed' | 'enhanced';

/** Candidate evidence from one engine/zone. `confidence` is display metadata, never a truth score. */
export interface PrescriptionOcrFieldCandidate {
  field: string;
  value: string;
  engine: PrescriptionOcrEngineId;
  zone: PrescriptionOcrZone;
  transform: PrescriptionOcrTransform;
  explicitlyLabelled: boolean;
  confidence?: number;
  bounds?: { x: number; y: number; width: number; height: number };
}

export interface PrescriptionOcrFieldResolution {
  field: string;
  proposedValue: string | null;
  corroborated: boolean;
  ambiguous: boolean;
  candidates: PrescriptionOcrFieldCandidate[];
  supportingEngines: PrescriptionOcrEngineId[];
}

/**
 * Conservative engine arbitration. OCR confidence values do not influence
 * candidate selection; conflicts stay unresolved for manual review.
 */
export function resolvePrescriptionOcrFields(
  candidates: PrescriptionOcrFieldCandidate[]
): PrescriptionOcrFieldResolution[] {
  const byField = new Map<string, PrescriptionOcrFieldCandidate[]>();
  for (const candidate of candidates) {
    if (!candidate.value.trim()) continue;
    const list = byField.get(candidate.field) || [];
    list.push(candidate);
    byField.set(candidate.field, list);
  }

  return [...byField.entries()].map(([field, values]) => {
    const groups = new Map<string, PrescriptionOcrFieldCandidate[]>();
    for (const candidate of values) {
      const normalized = normalizeCandidate(candidate.value);
      if (!normalized) continue;
      const group = groups.get(normalized) || [];
      group.push(candidate);
      groups.set(normalized, group);
    }
    const ranked = [...groups.values()].map(group => ({
      group,
      engines: new Set(group.map(candidate => candidate.engine)).size
    })).sort((a, b) => b.engines - a.engines);
    const winner = ranked[0];
    const tied = !!winner && ranked.length > 1 && ranked[1].engines === winner.engines;
    const allAgree = !!winner && ranked.length === 1;
    const corroborated = !!winner && winner.engines > 1 && !tied;
    const proposed = winner && (allAgree || corroborated) && !tied
      ? [...winner.group].sort(compareEvidence)[0].value.trim()
      : winner && ranked.length === 1
        ? [...winner.group].sort(compareEvidence)[0].value.trim()
        : null;

    return {
      field,
      proposedValue: proposed,
      corroborated,
      ambiguous: tied || (!allAgree && !corroborated),
      candidates: [...values],
      supportingEngines: winner ? [...new Set(winner.group.map(candidate => candidate.engine))] : []
    };
  });
}

function compareEvidence(a: PrescriptionOcrFieldCandidate, b: PrescriptionOcrFieldCandidate): number {
  // Prefer explicit labels, then the unmodified source image. OCR confidence
  // is deliberately excluded because it is not calibrated accuracy.
  return Number(b.explicitlyLabelled) - Number(a.explicitlyLabelled)
    || Number(a.transform !== 'original') - Number(b.transform !== 'original');
}

function normalizeCandidate(value: string): string {
  return value.normalize('NFKC')
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
