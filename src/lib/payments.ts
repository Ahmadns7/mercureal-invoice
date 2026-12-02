import { invoiceTotals, parseNairaToKobo } from "./money";
import { formatDate, isValidISODate } from "./dates";
import { formatMoney, invoiceCurrency } from "./fx";
import { paymentMethodLabel } from "./labels";
import { newId } from "./ids";
import { PAYMENT_METHODS, type Invoice, type Payment, type PaymentMethod } from "./types";

/** Where an invoice stands once part payments are counted. */
export type PayState = "unpaid" | "partial" | "paid";

/** Invoice total in its own currency's minor units. */
export function invoiceTotalKobo(inv: Invoice): number {
  return invoiceTotals(inv.items, inv.withVat).totalKobo;
}

/**
 * Amount received so far in the invoice currency. Older invoices only had a paid flag,
 * so a paid invoice with no payment rows counts as fully paid. Never exceeds the total.
 */
export function paidKobo(inv: Invoice): number {
  const total = invoiceTotalKobo(inv);
  const payments = inv.payments ?? [];
  if (payments.length > 0) {
    const sum = payments.reduce((s, p) => s + p.amountKobo, 0);
    return Math.min(total, sum);
  }
  return inv.status === "paid" ? total : 0;
}

/** What is still owed, never negative. */
export function balanceKobo(inv: Invoice): number {
  return Math.max(0, invoiceTotalKobo(inv) - paidKobo(inv));
}

export function payState(inv: Invoice): PayState {
  const total = invoiceTotalKobo(inv);
  const paid = paidKobo(inv);
  if (total <= 0) return inv.status === "paid" ? "paid" : "unpaid";
  if (paid >= total) return "paid";
  return paid > 0 ? "partial" : "unpaid";
}

export function payStateLabel(state: PayState): string {
  return state === "paid" ? "Paid" : state === "partial" ? "Part paid" : "Unpaid";
}

/** Share of the invoice already paid, 0..1. */
export function paidRatio(inv: Invoice): number {
  const total = invoiceTotalKobo(inv);
  return total <= 0 ? 0 : Math.min(1, paidKobo(inv) / total);
}

/** Payments oldest first; a stable copy so callers can render safely. */
export function sortedPayments(inv: Invoice): Payment[] {
  return [...(inv.payments ?? [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Most recent payment, or undefined for an empty history. */
export function latestPayment(inv: Invoice): Payment | undefined {
  const list = sortedPayments(inv);
  return list[list.length - 1];
}

/**
 * Keep the legacy paid/unpaid flag, paid date and method in step with the payment rows,
 * so every existing screen, summary and export keeps working.
 */
export function syncStatus(inv: Invoice): Invoice {
  const state = payState(inv);
  if (state === "paid") {
    const last = latestPayment(inv);
    return {
      ...inv,
      status: "paid",
      paidDate: last?.date ?? inv.paidDate,
      paymentMethod: last?.method ?? inv.paymentMethod,
    };
  }
  return { ...inv, status: "unpaid", paidDate: undefined, paymentMethod: undefined };
}

/** Add a payment row (already validated) and recompute the paid status. */
export function withPayment(inv: Invoice, payment: Payment): Invoice {
  return syncStatus({ ...inv, payments: [...(inv.payments ?? []), payment] });
}

/** Remove one payment row by id and recompute the paid status. */
export function withoutPayment(inv: Invoice, paymentId: string): Invoice {
  return syncStatus({ ...inv, payments: (inv.payments ?? []).filter((p) => p.id !== paymentId) });
}

export interface PaymentDraft {
  amount: string;
  date: string;
  method: PaymentMethod;
  note: string;
}

export type PaymentResult = { ok: true; payment: Payment } | { ok: false; error: string };

/** Validate a typed part payment against what is still owed. */
export function buildPayment(inv: Invoice, draft: PaymentDraft, id: string = newId()): PaymentResult {
  const total = invoiceTotalKobo(inv);
  const due = balanceKobo(inv);
  if (total > 0 && due <= 0) return { ok: false, error: "This invoice is already fully paid." };
  if (!isValidISODate(draft.date)) return { ok: false, error: "Pick a valid payment date." };
  const amount = parseNairaToKobo(draft.amount);
  if (amount === null || amount <= 0) return { ok: false, error: "Enter an amount above zero." };
  if (amount > due) {
    return { ok: false, error: `That is more than the ${formatMoney(due, invoiceCurrency(inv))} still owed.` };
  }
  if (!(PAYMENT_METHODS as readonly string[]).includes(draft.method)) {
    return { ok: false, error: "Pick how the money came in." };
  }
  return {
    ok: true,
    payment: { id, date: draft.date, amountKobo: amount, method: draft.method, note: draft.note.trim() || undefined },
  };
}

/** Record the whole remaining balance as one payment. Null when nothing is owed. */
export function settlePayment(inv: Invoice, method: PaymentMethod, date: string, id: string = newId()): Payment | null {
  const due = balanceKobo(inv);
  if (due <= 0) return null;
  return { id, date, amountKobo: due, method };
}

/** Receipt lines shared by the copy button and the WhatsApp link. */
export function receiptText(inv: Invoice, clientName: string, payment?: Payment): string {
  const cur = invoiceCurrency(inv);
  const money = (minor: number) => formatMoney(minor, cur);
  const total = invoiceTotalKobo(inv);
  const paid = paidKobo(inv);
  const balance = balanceKobo(inv);
  const lines = ["*MercuReal payment receipt*", `Invoice: ${inv.number}`, `Client: ${clientName}`];
  if (payment) {
    lines.push(`Received: ${money(payment.amountKobo)} (${paymentMethodLabel(payment.method)})`);
    lines.push(`Date: ${formatDate(payment.date)}`);
    if (payment.note) lines.push(`Note: ${payment.note}`);
  }
  lines.push(`Invoice total: ${money(total)}`);
  lines.push(`Paid to date: ${money(paid)}`);
  lines.push(balance > 0 ? `Balance: ${money(balance)}` : `Balance: ${money(0)} (PAID IN FULL)`);
  return lines.join("\n");
}

/**
 * wa.me share link. Without a phone it opens WhatsApp's contact picker, which is what a
 * phone-first flow wants. A Nigerian local number (leading 0, 11 digits) becomes 234…
 */
export function whatsappUrl(text: string, phone?: string): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const number = /^0\d{10}$/.test(digits) ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
