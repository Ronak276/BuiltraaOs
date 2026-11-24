import { jsPDF } from "jspdf";
import type { Tables } from "@/integrations/supabase/types";

export function paymentReceipt(payment: Tables<"project_payments">, projectName: string) {
  const pdf = new jsPDF();
  const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    payment.amount,
  );
  pdf.setFontSize(22);
  pdf.text("Payment receipt", 20, 24);
  pdf.setFontSize(12);
  const lines = [
    projectName,
    `Payment ID: ${payment.id}`,
    `Received: ${payment.payment_date}`,
    `Amount: ${amount}`,
    `Method: ${payment.method}`,
    payment.reference && `Reference: ${payment.reference}`,
    payment.check_number && `Check number: ${payment.check_number}`,
  ].filter((line): line is string => Boolean(line));
  pdf.text(pdf.splitTextToSize(lines.join("\n"), 170), 20, 40);
  return pdf;
}
