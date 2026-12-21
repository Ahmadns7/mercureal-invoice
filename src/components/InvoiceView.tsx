import { formatDate } from "../lib/dates";
import { invoiceTotals, lineTotalKobo, VAT_PERCENT_LABEL } from "../lib/money";
import { formatMoney } from "../lib/fx";
import { paymentMethodLabel } from "../lib/labels";
import { invoiceCurrency } from "../lib/fx";
import { btnPrimary, btnSecondary } from "./ui";
import { useEffect, useState } from "react";
import type { AppData, Invoice } from "../lib/types";
import QRCode from "qrcode";
import { qrPayload } from "../lib/qr";
import { loadLogo } from "../lib/logo";
import { balanceKobo, paidKobo, sortedPayments } from "../lib/payments";

/** Renders the invoice QR as a PNG data URL (~120px on screen and print). */
export function InvoiceQr({ invoice }: { invoice: Invoice }) {
  const [src, setSrc] = useState<string | null>(null);
  const payload = qrPayload(invoice);
  // Re-render the QR only when the encoded text changes.
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(payload, { width: 240, margin: 1, errorCorrectionLevel: "M" })
      .then((u) => live && setSrc(u))
      .catch(() => live && setSrc(null));
    return () => { live = false; };
  }, [payload]);
  if (!src) return null;
  return <img src={src} alt="Invoice QR code" width={120} height={120} className="h-[120px] w-[120px]" />;
}

export function PayButtons({ link }: { link: string }) {
  if (!/^https:\/\//i.test(link)) return null;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy this payment link:", link);
    }
  }
  return (
    <div className="no-print mt-6 flex flex-wrap gap-2">
      <a href={link} target="_blank" rel="noopener noreferrer" className={btnPrimary + " text-center"}>Pay now</a>
      <button type="button" className={btnSecondary} onClick={copy}>{copied ? "Copied" : "Copy payment link"}</button>
    </div>
  );
}

export function InvoiceView({ invoice, data }: { invoice: Invoice; data: AppData }) {
  const client = data.clients.find((c) => c.id === invoice.clientId);
  const totals = invoiceTotals(invoice.items, invoice.withVat);
  const cur = invoiceCurrency(invoice);
  const money = (minor: number) => formatMoney(minor, cur);
  const logo = loadLogo();
  const payments = sortedPayments(invoice);
  const paid = paidKobo(invoice);
  const balance = balanceKobo(invoice);
  return (
    <div id="print-area" className="relative overflow-hidden rounded-xl bg-white p-6 text-stone-900">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          {logo && <img src={logo} alt="" className="mb-2 h-14 w-14 object-contain" />}
          <h2 className="text-2xl font-bold">INVOICE</h2>
          <div className="text-sm text-stone-600">{invoice.number}</div>
        </div>
        <div className="text-right text-sm text-stone-600">
          <div>Issued: {formatDate(invoice.issueDate)}</div>
          <div>Due: {formatDate(invoice.dueDate)}</div>
          {invoice.status === "paid" && invoice.paidDate && (
            <div>Paid {formatDate(invoice.paidDate)} via {paymentMethodLabel(invoice.paymentMethod)}</div>
          )}
        </div>
      </div>
      <div className="mt-6">
        <div className="text-xs uppercase text-stone-500">Bill to</div>
        <div className="font-medium">{client?.name ?? "Unknown client"}</div>
        {client?.email && <div className="text-sm">{client.email}</div>}
        {client?.address && <div className="whitespace-pre-line text-sm">{client.address}</div>}
      </div>
      <table className="mt-6 w-full table-fixed text-sm">
        <thead>
          <tr className="border-b border-stone-300 text-left">
            <th className="w-[46%] py-2 pr-2">Description</th>
            <th className="w-[10%] py-2 pr-2 text-right">Qty</th>
            <th className="hidden w-[20%] py-2 pr-2 text-right sm:table-cell">Unit</th>
            <th className="w-[24%] py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((i) => (
            <tr key={i.id} className="border-b border-stone-100">
              <td className="py-2 pr-2">{i.description}</td>
              <td className="py-2 pr-2 text-right">{i.quantity}</td>
              <td className="hidden py-2 pr-2 text-right sm:table-cell">{money(i.unitPriceKobo)}</td>
              <td className="py-2 text-right">{money(lineTotalKobo(i.quantity, i.unitPriceKobo))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-4 w-64 space-y-1 text-sm">
        <div className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotalKobo)}</span></div>
        {invoice.withVat && (
          <div className="flex justify-between"><span>VAT ({VAT_PERCENT_LABEL})</span><span>{money(totals.vatKobo)}</span></div>
        )}
        <div className="flex justify-between border-t border-stone-300 pt-1 font-semibold">
          <span>Total</span><span>{money(totals.totalKobo)}</span>
        </div>
        {payments.length > 0 && (
          <>
            <div className="flex justify-between text-stone-600"><span>Paid to date</span><span>{money(paid)}</span></div>
            <div className="flex justify-between font-semibold"><span>Balance due</span><span>{money(balance)}</span></div>
          </>
        )}
      </div>
      {payments.length > 0 && (
        <div className="mt-6">
          <div className="text-xs uppercase text-stone-500">Payments received</div>
          <ul className="mt-1 text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 border-b border-stone-100 py-1">
                <span>{formatDate(p.date)} · {paymentMethodLabel(p.method)}{p.note ? ` · ${p.note}` : ""}</span>
                <span className="shrink-0">{money(p.amountKobo)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div className="text-xs text-stone-500">
          {invoice.paymentLink ? "Scan to pay" : "Scan for invoice details"}
        </div>
        <InvoiceQr invoice={invoice} />
      </div>
      {invoice.paymentLink && invoice.status !== "paid" && <PayButtons link={invoice.paymentLink} />}
      {invoice.notes && <div className="mt-6 whitespace-pre-line text-sm text-stone-700">{invoice.notes}</div>}
    </div>
  );
}
