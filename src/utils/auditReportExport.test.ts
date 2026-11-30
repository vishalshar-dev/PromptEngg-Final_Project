import test from 'node:test';
import assert from 'node:assert/strict';
import type { ParsedReceipt, SavedAudit } from '../types/models';
import {
  buildAuditExportFilename,
  buildScannedAuditReportData,
  escapeAuditCsvCell,
  serializeScannedAuditCsv,
  serializeScannedAuditJson,
} from './auditReportExport';

const sampleReceipt: ParsedReceipt = {
  merchant: 'Blinkit',
  date: '2026-11-17T12:00:00.000Z',
  subtotal: 240,
  taxTotal: 18.5,
  deliveryFee: 40,
  total: 298.5,
  items: [
    {
      name: 'Amul Taaza Milk 500ml',
      price: 27,
      category: 'Dairy & Bakery',
      unit: '500ml',
      brand: 'Amul',
      matchedProductId: 'milk-1',
      isNewCatalogItem: false,
    },
    {
      name: 'Fortune Sunflower Oil 1L',
      price: 213,
      category: 'Groceries',
      unit: '1L',
      brand: 'Fortune',
      isNewCatalogItem: true,
    },
  ],
};

test('buildScannedAuditReportData builds single-receipt audit with automatic fee flags and shares', () => {
  const report = buildScannedAuditReportData({
    reportType: 'single-receipt-audit',
    parsedReceipts: [sampleReceipt],
    totalBudget: 12000,
    sessionBudget: 500,
    generatedAt: '2026-11-30T10:00:00.000Z',
  });

  assert.equal(report.schemaVersion, '1.0');
  assert.equal(report.reportType, 'single-receipt-audit');
  assert.equal(report.currency, 'INR');
  assert.equal(report.summary.receiptCount, 1);
  assert.equal(report.summary.itemCount, 2);
  assert.equal(report.summary.totalSubtotal, 240);
  assert.equal(report.summary.totalTax, 18.5);
  assert.equal(report.summary.totalDeliveryAndFees, 40);
  assert.equal(report.summary.totalReceiptSpend, 298.5);
  assert.equal(report.summary.feeFlagCount, 1);
  assert.equal(report.summary.estimatedFeeExposure, 40);

  assert.equal(report.receipts[0].feeSharePct, 16.67);
  assert.equal(report.receipts[0].taxSharePct, 7.71);
  assert.equal(report.receipts[0].items[0].matchedInCatalog, true);
  assert.equal(report.receipts[0].items[1].matchedInCatalog, false);
  assert.equal(report.feeFlags[0].type, 'handling_fee');
  assert.equal(report.feeFlags[0].severity, 'critical');
});

test('serializeScannedAuditJson produces valid structured JSON round-tripping all receipt data', () => {
  const savedAudit: SavedAudit = {
    id: 'audit-1',
    timestamp: '2026-11-29T09:00:00.000Z',
    source: 'Blinkit',
    subtotal: 240,
    extraFees: 58.5,
    total: 298.5,
    flags: [
      {
        type: 'Delivery & Handling Fee',
        severity: 'critical',
        message: 'Delivery & handling fees of ₹40 detected',
        estimatedCost: 40,
      },
    ],
  };

  const report = buildScannedAuditReportData({
    reportType: 'audit-panel-report',
    parsedReceipts: [sampleReceipt],
    savedAudits: [savedAudit],
    totalBudget: 15000,
    sessionBudget: null,
    generatedAt: '2026-11-30T10:00:00.000Z',
  });

  const json = serializeScannedAuditJson(report);
  const parsed = JSON.parse(json) as typeof report;

  assert.equal(parsed.schemaVersion, '1.0');
  assert.equal(parsed.receipts.length, 1);
  assert.equal(parsed.receipts[0].items.length, 2);
  assert.equal(parsed.savedAudits.length, 1);
  assert.equal(parsed.summary.monthlyBudget, 15000);
  assert.equal(parsed.summary.sessionBudget, null);
});

test('escapeAuditCsvCell escapes delimiters and neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeAuditCsvCell('Milk, 500ml'), '"Milk, 500ml"');
  assert.equal(escapeAuditCsvCell('20" Pack'), '"20"" Pack"');
  assert.equal(escapeAuditCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeAuditCsvCell('+1234'), "'+1234");
  assert.equal(escapeAuditCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(escapeAuditCsvCell(-42), '-42');
  assert.equal(escapeAuditCsvCell(true), 'Yes');
});

test('serializeScannedAuditCsv renders structured sections cleanly for receipts, items, and flags', () => {
  const report = buildScannedAuditReportData({
    reportType: 'single-receipt-audit',
    parsedReceipts: [
      {
        ...sampleReceipt,
        merchant: '=Blinkit, Quick Mart',
      },
    ],
    generatedAt: '2026-11-30T10:00:00.000Z',
  });

  const csv = serializeScannedAuditCsv(report);
  assert.ok(csv.includes('CartAudit Scanned Audit Report'));
  assert.ok(csv.includes('Summary Metric,Value'));
  assert.ok(csv.includes('Receipts Included,1'));
  assert.ok(csv.includes('Receipt #,Merchant,Date,Items,Subtotal (INR)'));
  assert.ok(csv.includes('Receipt #,Merchant,Date,Item Name,Category,Brand,Unit,Price (INR),In Catalog'));
  assert.ok(csv.includes('Amul Taaza Milk 500ml,Dairy & Bakery,Amul,500ml,27,Yes'));
  assert.ok(csv.includes(`"'=Blinkit, Quick Mart"`));
  assert.ok(csv.includes('Flag ID,Severity,Flag Type,Target,Estimated Cost (INR),Audit Note'));
});

test('serializeScannedAuditCsv handles empty receipt state gracefully without crashing', () => {
  const report = buildScannedAuditReportData({
    reportType: 'audit-panel-report',
    parsedReceipts: [],
    feeFlags: [],
    generatedAt: '2026-11-30T10:00:00.000Z',
  });

  const csv = serializeScannedAuditCsv(report);
  assert.ok(csv.includes('Receipts Included,0'));
  assert.ok(csv.includes('No scanned receipts in current session'));
  assert.ok(csv.includes('No hidden fees or dark patterns detected'));
});

test('buildAuditExportFilename generates clean slugified filenames for json and csv', () => {
  const fixedDate = new Date('2026-11-30T09:00:00.000Z');
  assert.equal(
    buildAuditExportFilename('json', 'Swiggy Instamart #12!', fixedDate),
    'cartaudit-swiggy-instamart-12-2026-11-30.json'
  );
  assert.equal(
    buildAuditExportFilename('csv', undefined, fixedDate),
    'cartaudit-audit-report-2026-11-30.csv'
  );
});
