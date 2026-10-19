import fs from 'fs';
import { reviewVendorDocumentWithClaude } from '../src/lib/vendor-document-review.server.ts';

async function main() {
  console.log('--- TEST 1: W-9 against COI slot (Should be REJECTED) ---');
  const w9Buffer = fs.readFileSync('public/sample-docs/ronak/Ronak_W9_Signed.pdf');
  const res = await reviewVendorDocumentWithClaude({
    fileName: 'Ronak_W9_Signed.pdf',
    docType: 'coi',
    vendorName: 'Ronak',
    mimeType: 'application/pdf',
    buffer: w9Buffer,
  });
  console.log('Accepted (Should be false):', res.accepted);
  console.log('Rejection reason:', res.rejectionReason);

  console.log('\n--- TEST 2: Valid ACORD 25 COI (Should be ACCEPTED) ---');
  const coiBuffer = fs.readFileSync('public/sample-docs/ronak/Ronak_COI_Insurance.pdf');
  const res2 = await reviewVendorDocumentWithClaude({
    fileName: 'Ronak_COI_Insurance.pdf',
    docType: 'coi',
    vendorName: 'Ronak',
    mimeType: 'application/pdf',
    buffer: coiBuffer,
  });
  console.log('Accepted (Should be true):', res2.accepted);
  console.log('Extracted policyNumber:', res2.policyNumber);
  console.log('Extracted expirationDate:', res2.expirationDate);
  console.log('Extracted insurerName:', res2.insurerName);

  console.log('\n--- TEST 3: User Uploaded Reference Document (media_1792393375837.pdf) ---');
  const userPdfBuffer = fs.readFileSync('C:/Users/UXDLab/.gemini/antigravity-ide/brain/0b855925-b45a-495a-9ee9-ffe256f42d65/.user_uploaded/media_1792393375837.pdf');
  const res3 = await reviewVendorDocumentWithClaude({
    fileName: 'media_1792393375837.pdf',
    docType: 'coi',
    vendorName: 'Ronak',
    mimeType: 'application/pdf',
    buffer: userPdfBuffer,
  });
  console.log('Accepted:', res3.accepted);
  console.log('Expiration Date:', res3.expirationDate);
  console.log('Rejection reason:', res3.rejectionReason);
  console.log('Evidence:', res3.evidence);

  console.log('\n--- TEST 4: W-9 for Ronak with Victorious Paints PDF (Should be REJECTED for name mismatch) ---');
  const res4 = await reviewVendorDocumentWithClaude({
    fileName: 'Victorious_Paints_W9.pdf',
    docType: 'w9',
    vendorName: 'Ronak',
    mimeType: 'application/pdf',
    buffer: userPdfBuffer,
  });
  console.log('Accepted (Should be false):', res4.accepted);
  console.log('Rejection reason:', res4.rejectionReason);
  console.log('Evidence:', res4.evidence);
}

main().catch((err) => {
  console.error("Test error:", err);
  process.exit(1);
});
