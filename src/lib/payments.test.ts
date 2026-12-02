import { describe, expect, it } from "vitest";
import {
  balanceKobo,
  buildPayment,
  invoiceTotalKobo,
  paidKobo,
  paidRatio,
  payState,
  payStateLabel,
  receiptText,
  settlePayment,
  sortedPayments,
  syncStatus,
  whatsappUrl,
  withPayment,
  withoutPayment,
} from "./payments";
import type { Invoice, Payment } from "./types";

function invoice(over: Partial<Invoice> = {}): Invoice {
  return {
    id: "inv-1",
    number: "INV-2026-001",
    clientId: "c-1",
    issueDate: "2026-11-01",
    dueDate: "2026-11-15",
    items: [{ id: "l1", description: "Flyer design", quantity: 2, unitPriceKobo: 5000000 }],
    withVat: false,
    status: "unpaid",
    notes: "",
    ...over,
  };
}

const pay = (amountKobo: number, date = "2026-11-10", id = "p1"): Payment => ({
  id,
  date,
  amountKobo,
  method: "bank_transfer",
});

describe("part payments", () => {
  it("totals the invoice from its lines", () => {
    expect(invoiceTotalKobo(invoice())).toBe(10000000);
    expect(invoiceTotalKobo(invoice({ withVat: true }))).toBe(10750000);
  });

  it("keeps legacy paid invoices paid without any payment rows", () => {
    const legacy = invoice({ status: "paid", paidDate: "2026-11-12" });
    expect(paidKobo(legacy)).toBe(10000000);
    expect(balanceKobo(legacy)).toBe(0);
    expect(payState(legacy)).toBe("paid");
  });

  it("treats an unpaid legacy invoice as nothing received", () => {
    expect(paidKobo(invoice())).toBe(0);
    expect(balanceKobo(invoice())).toBe(10000000);
    expect(payState(invoice())).toBe("unpaid");
  });

  it("tracks a part payment and the remaining balance", () => {
    const inv = withPayment(invoice(), pay(4000000));
    expect(paidKobo(inv)).toBe(4000000);
    expect(balanceKobo(inv)).toBe(6000000);
    expect(payState(inv)).toBe("partial");
    expect(payStateLabel(payState(inv))).toBe("Part paid");
    expect(paidRatio(inv)).toBeCloseTo(0.4);
    expect(inv.status).toBe("unpaid");
    expect(inv.paidDate).toBeUndefined();
  });

  it("flips to paid when the rows cover the total, and keeps the last date and method", () => {
    let inv = withPayment(invoice(), pay(4000000, "2026-11-05", "p1"));
    inv = withPayment(inv, { ...pay(6000000, "2026-11-20", "p2"), method: "cash" });
    expect(payState(inv)).toBe("paid");
    expect(balanceKobo(inv)).toBe(0);
    expect(paidRatio(inv)).toBe(1);
    expect(inv.status).toBe("paid");
    expect(inv.paidDate).toBe("2026-11-20");
    expect(inv.paymentMethod).toBe("cash");
  });

  it("never reports more paid than the invoice total", () => {
    const inv = { ...invoice(), payments: [pay(9000000, "2026-11-05", "p1"), pay(9000000, "2026-11-06", "p2")] };
    expect(paidKobo(inv)).toBe(10000000);
    expect(balanceKobo(inv)).toBe(0);
    expect(payState(inv)).toBe("paid");
  });

  it("goes back to partial or unpaid when a payment is deleted", () => {
    let inv = withPayment(invoice(), pay(4000000, "2026-11-05", "p1"));
    inv = withPayment(inv, pay(6000000, "2026-11-06", "p2"));
    expect(payState(inv)).toBe("paid");

    const partial = withoutPayment(inv, "p2");
    expect(payState(partial)).toBe("partial");
    expect(balanceKobo(partial)).toBe(6000000);
    expect(partial.status).toBe("unpaid");

    const empty = withoutPayment(partial, "p1");
    expect(payState(empty)).toBe("unpaid");
    expect(balanceKobo(empty)).toBe(10000000);
  });

  it("sorts payments oldest first without mutating the invoice", () => {
    const rows = [pay(100, "2026-11-20", "b"), pay(100, "2026-11-02", "a")];
    const inv = { ...invoice(), payments: rows };
    expect(sortedPayments(inv).map((p) => p.id)).toEqual(["a", "b"]);
    expect(inv.payments!.map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("syncStatus rebuilds the legacy flag from the rows", () => {
    const stale = { ...invoice(), status: "paid" as const, payments: [pay(2500000)] };
    const fixed = syncStatus(stale);
    expect(fixed.status).toBe("unpaid");
    expect(fixed.paidDate).toBeUndefined();
  });
});

describe("buildPayment", () => {
  it("accepts a valid part payment in naira text", () => {
    const res = buildPayment(invoice(), { amount: "25,000.50", date: "2026-11-09", method: "cash", note: "  ref 12 " }, "p9");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.payment).toEqual({ id: "p9", date: "2026-11-09", amountKobo: 2500050, method: "cash", note: "ref 12" });
  });

  it("rejects zero, junk and dates that are not ISO days", () => {
    expect(buildPayment(invoice(), { amount: "0", date: "2026-11-09", method: "cash", note: "" }).ok).toBe(false);
    expect(buildPayment(invoice(), { amount: "abc", date: "2026-11-09", method: "cash", note: "" }).ok).toBe(false);
    expect(buildPayment(invoice(), { amount: "100", date: "09/11/2026", method: "cash", note: "" }).ok).toBe(false);
  });

  it("rejects paying more than what is still owed", () => {
    const inv = withPayment(invoice(), pay(9000000));
    const res = buildPayment(inv, { amount: "20,000", date: "2026-11-12", method: "cash", note: "" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toContain("10,000.00");
  });

  it("refuses any payment on an invoice already paid in full", () => {
    const res = buildPayment(invoice({ status: "paid" }), { amount: "100", date: "2026-11-12", method: "cash", note: "" });
    expect(res.ok).toBe(false);
  });

  it("settlePayment clears exactly the balance, and nothing when nothing is owed", () => {
    const inv = withPayment(invoice(), pay(3000000));
    expect(settlePayment(inv, "cash", "2026-11-25", "p-settle")).toEqual({
      id: "p-settle",
      date: "2026-11-25",
      amountKobo: 7000000,
      method: "cash",
    });
    expect(settlePayment(invoice({ status: "paid" }), "cash", "2026-11-25")).toBeNull();
  });
});

describe("sharing", () => {
  it("writes a receipt for one part payment with the balance left", () => {
    const inv = withPayment(invoice(), pay(4000000, "2026-11-10"));
    const text = receiptText(inv, "Ada Obi", inv.payments![0]);
    expect(text).toContain("INV-2026-001");
    expect(text).toContain("Ada Obi");
    expect(text).toContain("Received:");
    expect(text).toContain("Balance:");
    expect(text).not.toContain("PAID IN FULL");
  });

  it("marks a settled receipt as paid in full", () => {
    const inv = withPayment(invoice(), pay(10000000));
    const text = receiptText(inv, "Ada Obi", inv.payments![0]);
    expect(text).toContain("PAID IN FULL");
  });

  it("builds a wa.me link with the text encoded, and a Nigerian 0-number as 234", () => {
    const url = whatsappUrl("Hello & thanks", "0803 123 4567");
    expect(url.startsWith("https://wa.me/2348031234567?text=")).toBe(true);
    expect(url).toContain(encodeURIComponent("Hello & thanks"));
  });

  it("leaves an international number alone and still opens WhatsApp without one", () => {
    expect(whatsappUrl("hi", "+44 7700 900123")).toBe(`https://wa.me/447700900123?text=hi`);
    expect(whatsappUrl("hi")).toBe("https://wa.me/?text=hi");
  });
});
