import type { AppData } from "./types";
import { PAYMENT_METHODS, EXPENSE_CATEGORIES } from "./types";
import { isValidISODate } from "./dates";

export const STORAGE_KEY = "mercureal-invoice:v1";

export function emptyData(): AppData {
  return { version: 1, clients: [], invoices: [], expenses: [], incomes: [], budgets: {} };
}

export function loadData(storage: Storage = localStorage): AppData {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyData();
    const parsed = parseImport(raw);
    return parsed ?? emptyData();
  } catch {
    return emptyData();
  }
}

export function saveData(data: AppData, storage: Storage = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function exportJSON(data: AppData): string {
  return JSON.stringify(data, null, 2);
}

/** Validate an import payload. Returns null when the shape is invalid. */
export function parseImport(text: string): AppData | null {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const d = obj as Record<string, unknown>;
  if (d.version !== 1) return null;
  if (!Array.isArray(d.clients) || !Array.isArray(d.invoices) || !Array.isArray(d.expenses)) {
    return null;
  }
  // Older backups have no incomes/budgets: default them rather than reject.
  if (d.incomes === undefined) d.incomes = [];
  if (d.budgets === undefined) d.budgets = {};
  if (!Array.isArray(d.incomes) || typeof d.budgets !== "object" || d.budgets === null) return null;
  for (const i of d.invoices as Record<string, unknown>[]) {
    if (typeof i.id !== "string" || typeof i.number !== "string") return null;
    if (typeof i.issueDate !== "string" || !isValidISODate(i.issueDate)) return null;
    if (typeof i.dueDate !== "string" || !isValidISODate(i.dueDate)) return null;
    if (i.status !== "paid" && i.status !== "unpaid") return null;
    if (i.paymentMethod !== undefined && !(PAYMENT_METHODS as readonly unknown[]).includes(i.paymentMethod)) return null;
    // A crafted backup must not smuggle a javascript:/data:/http payment link into the Pay button or QR.
    if (i.paymentLink !== undefined && (typeof i.paymentLink !== "string" || !/^https:\/\//i.test(i.paymentLink))) {
      delete i.paymentLink;
    }
    if (!Array.isArray(i.items)) return null;
    // Part payments are optional (older backups have none) but must be well formed when present.
    if (i.payments !== undefined) {
      if (!Array.isArray(i.payments)) return null;
      for (const p of i.payments as Record<string, unknown>[]) {
        if (!p || typeof p !== "object") return null;
        if (typeof p.id !== "string" || p.id === "") return null;
        if (typeof p.date !== "string" || !isValidISODate(p.date)) return null;
        if (typeof p.amountKobo !== "number" || !Number.isInteger(p.amountKobo) || p.amountKobo <= 0) return null;
        if (!(PAYMENT_METHODS as readonly unknown[]).includes(p.method)) return null;
        if (p.note !== undefined && typeof p.note !== "string") return null;
      }
    }
  }
  for (const e of d.expenses as Record<string, unknown>[]) {
    if (typeof e.id !== "string" || typeof e.date !== "string" || !isValidISODate(e.date)) return null;
    if (typeof e.amountKobo !== "number" || !Number.isInteger(e.amountKobo) || e.amountKobo < 0) return null;
    if (!(EXPENSE_CATEGORIES as readonly unknown[]).includes(e.category)) return null;
  }
  return obj as AppData;
}
