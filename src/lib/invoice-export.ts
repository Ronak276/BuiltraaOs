import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import logoAsset from "@/assets/buildos-logo.png.asset.json";

const BRAND_DEEP: [number, number, number] = [40, 48, 110];
const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];

export type InvoiceDoc = {
  invoice_number: string;
  plan_name: string;
  period_start: string;
  period_end: string;
  subtotal: number;
  discount: number;
  total: number;
  status: string;
  issued_on: string;
  paid_on?: string | null;
};

const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n) || 0);

const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

async function loadLogo(): Promise<string | null> {
  try {
    const r = await fetch(logoAsset.url);
    if (!r.ok) return null;
    const blob = await r.blob();
    return await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function download(doc: jsPDF, filename: string) {
  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Renders one invoice, or a combined statement when several are passed. */
export async function exportInvoicesPdf(invoices: InvoiceDoc[], billTo: string) {
  if (invoices.length === 0) return;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const logo = await loadLogo();
  const W = doc.internal.pageSize.getWidth();

  if (logo) {
    try {
      doc.addImage(logo, "PNG", 48, 40, 34, 34);
    } catch {
      /* logo is decorative */
    }
  }
  doc.setTextColor(...BRAND_DEEP);
  doc.setFont("helvetica", "bold").setFontSize(18);
  doc.text("BuildOS", logo ? 92 : 48, 62);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...MUTED);
  doc.text("Modern Development", logo ? 92 : 48, 76);

  doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(...INK);
  doc.text(invoices.length === 1 ? "Invoice" : "Billing statement", W - 48, 62, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...MUTED);
  doc.text(`Issued ${day(new Date().toISOString())}`, W - 48, 76, { align: "right" });

  doc.setFontSize(9).setTextColor(...MUTED);
  doc.text("Billed to", 48, 112);
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...INK);
  doc.text(billTo || "BuildOS account", 48, 128);

  autoTable(doc, {
    startY: 152,
    head: [["Invoice", "Plan", "Period", "Subtotal", "Credits", "Total", "Status"]],
    body: invoices.map((i) => [
      i.invoice_number,
      i.plan_name,
      `${day(i.period_start)} – ${day(i.period_end)}`,
      money(i.subtotal),
      i.discount ? `-${money(i.discount)}` : "—",
      money(i.total),
      i.status === "paid" ? "Paid" : i.status,
    ]),
    styles: { fontSize: 9, cellPadding: 6, textColor: INK },
    headStyles: { fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [246, 247, 251] },
    columnStyles: {
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" },
    },
  });

  const endY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 200;
  const total = invoices.reduce((s, i) => s + (Number(i.total) || 0), 0);
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...INK);
  doc.text(`Total ${money(total)}`, W - 48, endY + 26, { align: "right" });

  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED);
  doc.text("Underwritten on BuildOS.", 48, doc.internal.pageSize.getHeight() - 36);

  const name =
    invoices.length === 1
      ? `buildos-invoice-${invoices[0]!.invoice_number}.pdf`
      : "buildos-billing-statement.pdf";
  download(doc, name);
}
