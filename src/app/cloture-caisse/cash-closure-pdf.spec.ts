import { buildCashClosurePdf } from './cash-closure-pdf';

describe('buildCashClosurePdf', () => {
  it('génère un vrai document PDF contenant le résumé de caisse', async () => {
    const source = document.createElement('section');
    source.innerHTML = '<h1>Clôture de caisse — Tunis</h1><p>Solde attendu : 145.000 TND</p>';
    document.body.appendChild(source);

    try {
      const pdf = await buildCashClosurePdf(source, 'cloture-caisse-test.pdf');
      expect(pdf).toEqual(jasmine.any(Blob));
      expect(pdf.type).toBe('application/pdf');
      expect(pdf.size).toBeGreaterThan(1000);
      expect(await pdf.slice(0, 5).text()).toBe('%PDF-');
    } finally {
      source.remove();
    }
  });
});
