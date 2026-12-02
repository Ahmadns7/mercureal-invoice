import { useState } from "react";
import { formatDate, todayISO } from "../lib/dates";
import { formatMoney, invoiceCurrency } from "../lib/fx";
import { paymentMethodLabel } from "../lib/labels";
import { loadLogo } from "../lib/logo";
import {
  balanceKobo,
  buildPayment,
  invoiceTotalKobo,
  paidKobo,
  paidRatio,
  payState,
  payStateLabel,
  receiptText,
  sortedPayments,
  whatsappUrl,
  withPayment,
  withoutPayment,
} from "../lib/payments";
import { reminderText } from "../lib/reminders";
import { PAYMENT_METHODS, type Client, type Invoice, type Payment, type PaymentMethod } from "../lib/types";
import { Badge, btnDanger, btnPrimary, btnSecondary, card, Field, inputClass, ProgressBar } from "./ui";

function tone(state: ReturnType<typeof payState>): "good" | "warn" | "neutral" {
  return state === "paid" ? "good" : state === "partial" ? "warn" : "neutral";
}

/** Copy helper that works on phones without the async clipboard API. */
function useCopy() {
  const [copied, setCopied] = useState(false);
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("Copy this text:", text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return { copied, copy };
}

/**
 * Phone-first payment tracking for one invoice: what is left, every part payment received,
 * and the WhatsApp share/copy actions. Renders outside the print area.
 */
export function PaymentsPanel({
  invoice,
  client,
  onChange,
  onOpenReceipt,
}: {
  invoice: Invoice;
  client?: Client;
  onChange: (inv: Invoice) => void;
  onOpenReceipt: (paymentId?: string) => void;
}) {
  const cur = invoiceCurrency(invoice);
  const money = (minor: number) => formatMoney(minor, cur);
  const total = invoiceTotalKobo(invoice);
  const paid = paidKobo(invoice);
  const balance = balanceKobo(invoice);
  const state = payState(invoice);
  const payments = sortedPayments(invoice);
  const name = client?.name?.trim() || "your client";
  const reminder = reminderText(invoice, client, todayISO());
  const { copied, copy } = useCopy();

  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  function record() {
    const result = buildPayment(invoice, { amount, date, method, note });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onChange(withPayment(invoice, result.payment));
    setAmount("");
    setNote("");
    setError("");
  }

  function remove(payment: Payment) {
    if (!window.confirm(`Delete the ${money(payment.amountKobo)} payment from ${formatDate(payment.date)}?`)) return;
    onChange(withoutPayment(invoice, payment.id));
  }

  return (
    <div className="no-print space-y-4">
      <div className={card + " !p-4"}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">Part payments</h3>
          <Badge tone={tone(state)}>{payStateLabel(state)}</Badge>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="text-xs text-stone-500 dark:text-stone-400">{balance > 0 ? "Balance due" : "Fully paid"}</div>
            <div className="text-2xl font-bold text-stone-900 dark:text-stone-50">{money(balance)}</div>
          </div>
          <div className="text-right text-xs text-stone-500 dark:text-stone-400">
            <div>{money(paid)} of {money(total)} received</div>
            <div>{payments.length} payment{payments.length === 1 ? "" : "s"}</div>
          </div>
        </div>
        <div className="mt-3">
          <ProgressBar ratio={paidRatio(invoice)} label={`${Math.round(paidRatio(invoice) * 100)}% paid`} />
        </div>
      </div>

      {payments.length > 0 && (
        <div className={card + " !p-0"}>
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="font-semibold text-stone-900 dark:text-stone-50">{money(p.amountKobo)}</div>
                  <div className="truncate text-xs text-stone-500 dark:text-stone-400">
                    {formatDate(p.date)} · {paymentMethodLabel(p.method)}
                    {p.note ? ` · ${p.note}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" className={btnSecondary + " !px-2 !py-1 !text-xs"} onClick={() => onOpenReceipt(p.id)}>
                    Receipt
                  </button>
                  <button type="button" className={btnDanger + " !px-2 !py-1 !text-xs"} onClick={() => remove(p)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {balance > 0 ? (
        <div className={card}>
          <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-50">Record a payment</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label={`Amount (${cur})`}>
              <div className="flex gap-2">
                <input
                  className={inputClass}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-label="Amount received"
                />
                <button
                  type="button"
                  className={btnSecondary + " shrink-0"}
                  onClick={() => setAmount((balance / 100).toFixed(2))}
                >
                  Full
                </button>
              </div>
            </Field>
            <Field label="Date received">
              <input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="How it came in">
              <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{paymentMethodLabel(m)}</option>
                ))}
              </select>
            </Field>
            <Field label="Note (optional)">
              <input
                className={inputClass}
                placeholder="e.g. transfer ref"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </div>
          {error && <div className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</div>}
          <div className="mt-3">
            <button type="button" className={btnPrimary + " w-full"} onClick={record}>
              Record payment
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
          This invoice is paid in full. Nothing left to collect.
        </div>
      )}

      <div className={card}>
        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-50">Send to {name}</h3>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button type="button" className={btnPrimary + " text-center"} onClick={() => onOpenReceipt()}>
            Printable receipt
          </button>
          <a
            className={btnSecondary + " text-center"}
            href={whatsappUrl(receiptText(invoice, name, payments[payments.length - 1]), client?.phone)}
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp receipt
          </a>
          {balance > 0 && (
            <a
              className={btnSecondary + " text-center"}
              href={whatsappUrl(reminder, client?.phone)}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp reminder
            </a>
          )}
          <button type="button" className={btnSecondary} onClick={() => copy(reminder)}>
            {copied ? "Copied" : "Copy reminder"}
          </button>
        </div>
        {!client?.phone && (
          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
            No phone on this client yet. WhatsApp will open your contact picker; add a number on the client to message them directly.
          </p>
        )}
      </div>
    </div>
  );
}

/** Printable payment receipt for one part payment, or for the whole invoice when none is picked. */
export function ReceiptView({
  invoice,
  client,
  payment,
  onBack,
}: {
  invoice: Invoice;
  client?: Client;
  payment?: Payment;
  onBack: () => void;
}) {
  const cur = invoiceCurrency(invoice);
  const money = (minor: number) => formatMoney(minor, cur);
  const total = invoiceTotalKobo(invoice);
  const paid = paidKobo(invoice);
  const balance = balanceKobo(invoice);
  const state = payState(invoice);
  const rows = sortedPayments(invoice);
  const logo = loadLogo();
  const name = client?.name?.trim() || "Unknown client";
  const printedOn = payment?.date ?? invoice.paidDate ?? todayISO();
  const text = receiptText(invoice, name, payment);
  const { copied, copy } = useCopy();

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={btnSecondary} onClick={onBack}>
          Back to invoice
        </button>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => window.print()}>
            Print / Save PDF
          </button>
          <a
            className={btnSecondary + " text-center"}
            href={whatsappUrl(text, client?.phone)}
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp
          </a>
          <button type="button" className={btnSecondary} onClick={() => copy(text)}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <div id="print-area" className="relative overflow-hidden rounded-xl bg-white p-5 text-stone-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            {logo && <img src={logo} alt="" className="mb-2 h-12 w-12 object-contain" />}
            <h2 className="text-xl font-bold">PAYMENT RECEIPT</h2>
            <div className="text-sm text-stone-600">{invoice.number}</div>
          </div>
          <div className="text-right text-xs text-stone-600">
            <div>{formatDate(printedOn)}</div>
            <div className="mt-1 flex justify-end">
              <span
                className={`inline-block rounded border-2 px-2 py-0.5 text-[11px] font-extrabold tracking-widest ${
                  state === "paid" ? "border-emerald-600 text-emerald-700" : "border-amber-600 text-amber-700"
                }`}
              >
                {state === "paid" ? "PAID IN FULL" : state === "partial" ? "PART PAID" : "UNPAID"}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-5 text-sm">
          <div className="text-xs uppercase text-stone-500">Received from</div>
          <div className="font-medium">{name}</div>
          {client?.phone && <div className="text-stone-600">{client.phone}</div>}
          {client?.email && <div className="text-stone-600">{client.email}</div>}
        </div>

        <table className="mt-5 w-full text-sm">
          <thead>
            <tr className="border-b border-stone-300 text-left">
              <th className="py-2">Date</th>
              <th className="py-2">Method</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td className="py-2 text-stone-500" colSpan={3}>No payment recorded on this invoice yet.</td>
              </tr>
            )}
            {rows.map((p) => (
              <tr key={p.id} className="border-b border-stone-100">
                <td className="py-2">{formatDate(p.date)}</td>
                <td className="py-2">{paymentMethodLabel(p.method)}{p.note ? ` · ${p.note}` : ""}</td>
                <td className="py-2 text-right font-medium">{money(p.amountKobo)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="ml-auto mt-4 w-full max-w-[16rem] space-y-1 text-sm">
          <div className="flex justify-between"><span>Invoice total</span><span>{money(total)}</span></div>
          <div className="flex justify-between"><span>Paid to date</span><span>{money(paid)}</span></div>
          <div className="flex justify-between border-t border-stone-300 pt-1 font-semibold">
            <span>Balance</span><span>{money(balance)}</span>
          </div>
        </div>

        <div className="mt-6 border-t border-stone-200 pt-3 text-xs text-stone-500">
          Thank you. Generated with MercuReal Invoice.
        </div>
      </div>
    </div>
  );
}
