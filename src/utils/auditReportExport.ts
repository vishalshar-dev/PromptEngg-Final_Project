import type {
  CartItem,
  FeeFlag,
  ParsedReceipt,
  SavedAudit,
  Transaction,
} from '../types/models';
import {
  detectCartSurcharges,
  detectReceiptFees,
  detectTransactionFees,
  FEE_TYPE_LABELS,
} from './auditEngine';
import { getEffectiveTransactionAmount } from './martEngine';

export type AuditExportFormat = 'json' | 'csv';

export interface ExportedAuditReceiptItem {
  name: string;
  category: string;
  brand: string | null;
  unit: string | null;
  price: number;
  matchedInCatalog: boolean;
}

export interface ExportedAuditReceipt {
  receiptNumber: number;
  merchant: string;
  date: string;
  itemCount: number;
  subtotal: number;
  taxTotal: number;
  deliveryFee: number;
  total: number;
  feeSharePct: number;
  taxSharePct: number;
  items: ExportedAuditReceiptItem[];
}

export interface ExportedAuditFlag {
  id: string;
  type: FeeFlag['type'];
  typeLabel: string;
  severity: FeeFlag['severity'];
  itemName: string;
  message: string;
  estimatedCost: number;
}

export interface ScannedAuditReport {
  schemaVersion: '1.0';
  reportType: 'single-receipt-audit' | 'audit-panel-report';
  generatedAt: string;
  currency: 'INR';
  summary: {
    receiptCount: number;
    itemCount: number;
    totalSubtotal: number;
    totalTax: number;
    totalDeliveryAndFees: number;
    totalReceiptSpend: number;
    feeFlagCount: number;
    estimatedFeeExposure: number;
    savedAuditCount: number;
    monthlyBudget: number | null;
    sessionBudget: number | null;
    totalLoggedSpend: number;
  };
  receipts: ExportedAuditReceipt[];
  feeFlags: ExportedAuditFlag[];
  savedAudits: SavedAudit[];
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function buildScannedAuditReportData(opts: {
  reportType: 'single-receipt-audit' | 'audit-panel-report';
  parsedReceipts: ParsedReceipt[];
  feeFlags?: FeeFlag[];
  items?: CartItem[];
  transactions?: Transaction[];
  savedAudits?: SavedAudit[];
  totalBudget?: number | null;
  sessionBudget?: number | null;
  generatedAt?: string;
}): ScannedAuditReport {
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  const receiptsInput = opts.parsedReceipts ?? [];
  const savedAudits = opts.savedAudits ?? [];
  const cartItems = (opts.items ?? []).filter((i) => i.quantity > 0);
  const transactions = opts.transactions ?? [];
  const activeTransactions = transactions.filter(
    (t) => t.status !== 'cancelled' && t.status !== 'refunded'
  );

  // Resolve fee flags: use provided flags when present, otherwise compute directly
  // so scanned receipts & active surcharges are always reflected in exports.
  let resolvedFlags: FeeFlag[];
  if (opts.feeFlags && opts.feeFlags.length > 0) {
    resolvedFlags = opts.feeFlags;
  } else if (opts.reportType === 'single-receipt-audit') {
    resolvedFlags = detectReceiptFees(receiptsInput);
  } else {
    resolvedFlags = [
      ...detectCartSurcharges(cartItems),
      ...detectReceiptFees(receiptsInput),
      ...detectTransactionFees(activeTransactions),
    ];
  }

  const receipts: ExportedAuditReceipt[] = receiptsInput.map((receipt, index) => {
    const computedSubtotal = receipt.items.reduce((sum, item) => sum + item.price, 0);
    const subtotal = round2(receipt.subtotal > 0 ? receipt.subtotal : computedSubtotal);
    const taxTotal = round2(receipt.taxTotal);
    const deliveryFee = round2(receipt.deliveryFee);
    const total = round2(
      receipt.total > 0 ? receipt.total : subtotal + taxTotal + deliveryFee
    );
    const feeSharePct = subtotal > 0 ? round2((deliveryFee / subtotal) * 100) : 0;
    const taxSharePct = subtotal > 0 ? round2((taxTotal / subtotal) * 100) : 0;

    return {
      receiptNumber: index + 1,
      merchant: receipt.merchant?.trim() || 'Receipt Scan',
      date: receipt.date,
      itemCount: receipt.items.length,
      subtotal,
      taxTotal,
      deliveryFee,
      total,
      feeSharePct,
      taxSharePct,
      items: receipt.items.map((item) => ({
        name: item.name,
        category: item.category?.trim() || 'Other Expenses',
        brand: item.brand?.trim() || null,
        unit: item.unit?.trim() || null,
        price: round2(item.price),
        matchedInCatalog: Boolean(
          item.matchedProductId || item.isNewCatalogItem === false
        ),
      })),
    };
  });

  const feeFlags: ExportedAuditFlag[] = resolvedFlags.map((flag) => ({
    id: flag.id,
    type: flag.type,
    typeLabel: FEE_TYPE_LABELS[flag.type] ?? flag.type,
    severity: flag.severity,
    itemName: flag.itemName,
    message: flag.message,
    estimatedCost: round2(flag.estimatedCost),
  }));

  const totalSubtotal = round2(receipts.reduce((sum, r) => sum + r.subtotal, 0));
  const totalTax = round2(receipts.reduce((sum, r) => sum + r.taxTotal, 0));
  const totalDeliveryAndFees = round2(
    receipts.reduce((sum, r) => sum + r.deliveryFee, 0)
  );
  const totalReceiptSpend = round2(receipts.reduce((sum, r) => sum + r.total, 0));
  const itemCount = receipts.reduce((sum, r) => sum + r.itemCount, 0);
  const estimatedFeeExposure = round2(
    feeFlags.reduce((sum, f) => sum + f.estimatedCost, 0)
  );
  const totalLoggedSpend = round2(
    transactions.reduce((sum, tx) => sum + getEffectiveTransactionAmount(tx), 0)
  );

  return {
    schemaVersion: '1.0',
    reportType: opts.reportType,
    generatedAt,
    currency: 'INR',
    summary: {
      receiptCount: receipts.length,
      itemCount,
      totalSubtotal,
      totalTax,
      totalDeliveryAndFees,
      totalReceiptSpend,
      feeFlagCount: feeFlags.length,
      estimatedFeeExposure,
      savedAuditCount: savedAudits.length,
      monthlyBudget:
        typeof opts.totalBudget === 'number' && Number.isFinite(opts.totalBudget)
          ? round2(opts.totalBudget)
          : null,
      sessionBudget:
        typeof opts.sessionBudget === 'number' && Number.isFinite(opts.sessionBudget)
          ? round2(opts.sessionBudget)
          : null,
      totalLoggedSpend,
    },
    receipts,
    feeFlags,
    savedAudits: savedAudits.map((audit) => ({
      ...audit,
      subtotal: round2(audit.subtotal),
      extraFees: round2(audit.extraFees),
      total: round2(audit.total),
      flags: audit.flags.map((f) => ({
        ...f,
        estimatedCost: round2(f.estimatedCost),
      })),
    })),
  };
}

export function escapeAuditCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  let text = String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvRow(cells: Array<string | number | boolean | null | undefined>): string {
  return cells.map(escapeAuditCsvCell).join(',');
}

export function serializeScannedAuditJson(report: ScannedAuditReport): string {
  return JSON.stringify(report, null, 2);
}

export function serializeScannedAuditCsv(report: ScannedAuditReport): string {
  const rows: string[] = [];

  rows.push(csvRow(['CartAudit Scanned Audit Report']));
  rows.push(csvRow(['Schema Version', report.schemaVersion]));
  rows.push(csvRow(['Report Type', report.reportType]));
  rows.push(csvRow(['Generated At', report.generatedAt]));
  rows.push(csvRow(['Currency', report.currency]));
  rows.push('');

  rows.push(csvRow(['Summary Metric', 'Value']));
  rows.push(csvRow(['Receipts Included', report.summary.receiptCount]));
  rows.push(csvRow(['Line Items Scanned', report.summary.itemCount]));
  rows.push(csvRow(['Subtotal (INR)', report.summary.totalSubtotal]));
  rows.push(csvRow(['Taxes (INR)', report.summary.totalTax]));
  rows.push(csvRow(['Delivery & Handling Fees (INR)', report.summary.totalDeliveryAndFees]));
  rows.push(csvRow(['Receipt Grand Total (INR)', report.summary.totalReceiptSpend]));
  rows.push(csvRow(['Audit Flags Raised', report.summary.feeFlagCount]));
  rows.push(csvRow(['Estimated Fee Exposure (INR)', report.summary.estimatedFeeExposure]));
  if (report.summary.monthlyBudget !== null) {
    rows.push(csvRow(['Monthly Budget (INR)', report.summary.monthlyBudget]));
  }
  if (report.summary.sessionBudget !== null) {
    rows.push(csvRow(['Session Budget Limit (INR)', report.summary.sessionBudget]));
  }
  rows.push('');

  rows.push(
    csvRow([
      'Receipt #',
      'Merchant',
      'Date',
      'Items',
      'Subtotal (INR)',
      'Tax (INR)',
      'Delivery & Fees (INR)',
      'Total (INR)',
      'Fee Share (%)',
      'Tax Share (%)',
    ])
  );
  if (report.receipts.length === 0) {
    rows.push(csvRow(['None', 'No scanned receipts in current session']));
  } else {
    for (const r of report.receipts) {
      rows.push(
        csvRow([
          r.receiptNumber,
          r.merchant,
          r.date,
          r.itemCount,
          r.subtotal,
          r.taxTotal,
          r.deliveryFee,
          r.total,
          r.feeSharePct,
          r.taxSharePct,
        ])
      );
    }
  }
  rows.push('');

  rows.push(
    csvRow([
      'Receipt #',
      'Merchant',
      'Date',
      'Item Name',
      'Category',
      'Brand',
      'Unit',
      'Price (INR)',
      'In Catalog',
    ])
  );
  const allItems = report.receipts.flatMap((r) =>
    r.items.map((item) => ({ receipt: r, item }))
  );
  if (allItems.length === 0) {
    rows.push(csvRow(['None', 'No scanned line items']));
  } else {
    for (const entry of allItems) {
      rows.push(
        csvRow([
          entry.receipt.receiptNumber,
          entry.receipt.merchant,
          entry.receipt.date,
          entry.item.name,
          entry.item.category,
          entry.item.brand ?? '',
          entry.item.unit ?? '',
          entry.item.price,
          entry.item.matchedInCatalog,
        ])
      );
    }
  }
  rows.push('');

  rows.push(
    csvRow([
      'Flag ID',
      'Severity',
      'Flag Type',
      'Target',
      'Estimated Cost (INR)',
      'Audit Note',
    ])
  );
  if (report.feeFlags.length === 0) {
    rows.push(csvRow(['clean', 'info', 'None', 'All Checked Sources', 0, 'No hidden fees or dark patterns detected']));
  } else {
    for (const flag of report.feeFlags) {
      rows.push(
        csvRow([
          flag.id,
          flag.severity,
          flag.typeLabel,
          flag.itemName,
          flag.estimatedCost,
          flag.message,
        ])
      );
    }
  }

  if (report.savedAudits.length > 0) {
    rows.push('');
    rows.push(
      csvRow([
        'Saved Audit ID',
        'Timestamp',
        'Source',
        'Subtotal (INR)',
        'Extra Fees (INR)',
        'Total (INR)',
        'Flag Count',
      ])
    );
    for (const audit of report.savedAudits) {
      rows.push(
        csvRow([
          audit.id,
          audit.timestamp,
          audit.source,
          audit.subtotal,
          audit.extraFees,
          audit.total,
          audit.flags.length,
        ])
      );
    }
  }

  return rows.join('\n');
}

export function buildAuditExportFilename(
  format: AuditExportFormat,
  scopeLabel?: string,
  now: Date = new Date()
): string {
  const datePart = Number.isNaN(now.getTime())
    ? 'report'
    : now.toISOString().slice(0, 10);
  const rawSlug = (scopeLabel ?? 'audit-report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const slug = rawSlug || 'audit-report';
  return `cartaudit-${slug}-${datePart}.${format}`;
}

export function downloadAuditReportFile(opts: {
  report: ScannedAuditReport;
  format: AuditExportFormat;
  scopeLabel?: string;
}): string {
  const filename = buildAuditExportFilename(opts.format, opts.scopeLabel);
  const isJson = opts.format === 'json';
  const content = isJson
    ? serializeScannedAuditJson(opts.report)
    : `\uFEFF${serializeScannedAuditCsv(opts.report)}`;
  const mimeType = isJson
    ? 'application/json;charset=utf-8'
    : 'text/csv;charset=utf-8';

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 250);
  return filename;
}
