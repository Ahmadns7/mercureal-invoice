import { formatDate, daysBetween } from "./dates";
import { formatMoney, invoiceCurrency } from "./fx";
import { balanceKobo, invoiceTotalKobo, paidKobo } from "./payments";
import type { Client, Invoice } from "./types";

/**
 * Plain-text payment reminder the user can paste into WhatsApp or email. Part-paid invoices ask
 * for what is left, not the original total.
 */
export function reminderText(inv: Invoice, client: Client | undefined, today: string): string {
  const name = client?.name?.trim() || "there";
  const cur = invoiceCurrency(inv);
  const late = daysBetween(inv.dueDate, today);
  const lateNote = late > 0 ? `, which is now ${late} day${late === 1 ? "" : "s"} past due` : "";
  const balance = balanceKobo(inv);
  const paid = paidKobo(inv);
  if (paid > 0 && balance > 0) {
    return `Hi ${name}, a friendly reminder that invoice ${inv.number} for ${formatMoney(invoiceTotalKobo(inv), cur)} was due on ${formatDate(inv.dueDate)}${lateNote}. Thank you for the ${formatMoney(paid, cur)} received so far; ${formatMoney(balance, cur)} is still outstanding. Please let me know when the balance is on its way. Thank you.`;
  }
  return `Hi ${name}, a friendly reminder that invoice ${inv.number} for ${formatMoney(balance, cur)} was due on ${formatDate(inv.dueDate)}${lateNote}. Please let me know when payment is on its way. Thank you.`;
}
