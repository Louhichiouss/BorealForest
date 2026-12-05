import html2pdf from 'html2pdf.js';

export function buildCashClosurePdf(element: HTMLElement, filename: string): Promise<Blob> {
  return html2pdf().set({
    filename,
    margin: 8,
    image: { type: 'jpeg', quality: 0.98 },
    enableLinks: true,
    html2canvas: {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      ignoreElements: (node: Element) => node.classList.contains('cash-banner-secondary')
        || node.classList.contains('cash-row-actions')
        || node.classList.contains('cash-detail-actions')
        || node.classList.contains('cash-modal-backdrop')
    },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' }
  }).from(element).outputPdf('blob');
}
