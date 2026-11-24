export type FundingNotice = {
  drawNumber: number | null;
  amount: number | null;
  date: string | null;
  reference: string | null;
};
export const isFundingNoticeName = (name: string) =>
  /(?:funding|disbursement|draw[ _-]*funded)[ _-]*(?:notice|confirmation|advice)/i.test(name);
