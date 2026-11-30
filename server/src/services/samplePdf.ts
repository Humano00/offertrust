import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Generates a real, deterministic-layout PDF document for demos and automated tests.
 */
export async function generateSampleOfferPdf(params: {
  companyName: string;
  companyDomain: string;
  offerReference: string;
  candidateName: string;
  candidateEmail: string;
  roleTitle: string;
  baseSalary: string;
  bonus: string;
  ctc: string;
  joiningDate: string;
  issuanceDate: string;
  expiryDate: string;
  hrEmail: string;
  extraNote?: string;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Offer Letter - ${params.offerReference}`);
  doc.setAuthor(params.companyName);
  doc.setCreator('OfferTrust Demo Generator');
  doc.setCreationDate(new Date('2026-01-15T10:00:00Z'));
  doc.setModificationDate(new Date('2026-01-15T10:00:00Z'));

  const page = doc.addPage([612, 792]);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  let y = 730;
  const draw = (text: string, bold = false, size = 11, gap = 20) => {
    const words = text.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length > 82) {
        lines.push(current.trim());
        current = w;
      } else {
        current = current ? `${current} ${w}` : w;
      }
    }
    if (current.trim()) lines.push(current.trim());

    for (let i = 0; i < lines.length; i++) {
      page.drawText(lines[i], {
        x: 56,
        y,
        size,
        font: bold ? fontBold : fontRegular,
        color: rgb(0.08, 0.12, 0.22),
      });
      y -= i === lines.length - 1 ? gap : 15;
    }
  };

  draw(params.companyName.toUpperCase(), true, 16, 22);
  draw(`Official Employment Offer Letter | Domain: ${params.companyDomain}`, false, 10, 28);
  draw(`Offer Reference: ${params.offerReference}`, true, 11, 18);
  draw(`Issuance Date: ${params.issuanceDate}   |   Expiry Date: ${params.expiryDate}`, false, 10, 28);

  draw(`Dear ${params.candidateName},`, true, 12, 20);
  draw(
    `We are pleased to extend an offer of employment for the position of ${params.roleTitle}`,
    false,
    11,
    16
  );
  draw(`at ${params.companyName}.`, false, 11, 26);

  draw('Compensation & Key Terms:', true, 12, 20);
  draw(`- Candidate Email: ${params.candidateEmail}`, false, 11, 18);
  draw(`- Base Salary: ${params.baseSalary}`, false, 11, 18);
  draw(`- Performance Bonus: ${params.bonus}`, false, 11, 18);
  draw(`- Total CTC: ${params.ctc}`, false, 11, 18);
  draw(`- Target Joining Date: ${params.joiningDate}`, false, 11, 28);

  if (params.extraNote) {
    draw(params.extraNote, false, 10, 24);
  }

  draw(`Issued by: ${params.hrEmail}`, false, 10, 16);
  draw(
    'Note: Verify this offer using its exact PDF SHA-256 hash on OfferTrust.',
    false,
    9,
    16
  );

  const bytes = await doc.save({ useObjectStreams: false });
  return Buffer.from(bytes);
}
