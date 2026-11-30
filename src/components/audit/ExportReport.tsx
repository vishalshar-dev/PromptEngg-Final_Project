import { useMemo, useState } from 'react';
import {
  FileText,
  Download,
  FileDown,
  FileJson,
  FileSpreadsheet,
  CheckCircle2,
  Check,
  Loader2,
} from 'lucide-react';
import { useAppStore } from '../../store/useStore';
import {
  generateReportText,
  downloadTextReport,
  downloadHtmlReport,
} from '../../utils/reportGenerator';
import {
  detectCartSurcharges,
  detectReceiptFees,
  detectTransactionFees,
} from '../../utils/auditEngine';
import {
  buildScannedAuditReportData,
  downloadAuditReportFile,
  serializeScannedAuditJson,
} from '../../utils/auditReportExport';
import { formatCurrency } from '../../utils/categoryStyles';
import { calculateCartTotals } from '../../utils/martEngine';

export function ExportReport() {
  const items = useAppStore((s) => s.items);
  const transactions = useAppStore((s) => s.transactions);
  const totalBudget = useAppStore((s) => s.totalBudget);
  const sessionBudget = useAppStore((s) => s.sessionBudget);
  const parsedReceipts = useAppStore((s) => s.parsedReceipts);
  const feeFlags = useAppStore((s) => s.feeFlags);
  const savedAudits = useAppStore((s) => s.savedAudits);

  const [exporting, setExporting] = useState<'json' | 'csv' | 'text' | 'html' | null>(null);
  const [recentExport, setRecentExport] = useState<'json' | 'csv' | 'text' | 'html' | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [previewFormat, setPreviewFormat] = useState<'summary' | 'json'>('summary');

  const cartItems = useMemo(() => items.filter((i) => i.quantity > 0), [items]);
  const activeTransactions = useMemo(
    () => transactions.filter((t) => t.status !== 'cancelled' && t.status !== 'refunded'),
    [transactions]
  );

  const effectiveFeeFlags = useMemo(() => {
    if (feeFlags.length > 0) return feeFlags;
    return [
      ...detectCartSurcharges(cartItems),
      ...detectReceiptFees(parsedReceipts),
      ...detectTransactionFees(activeTransactions),
    ];
  }, [feeFlags, cartItems, parsedReceipts, activeTransactions]);

  const cartTotal = calculateCartTotals(items).totalAmount;
  const totalFees = effectiveFeeFlags.reduce((sum, f) => sum + f.estimatedCost, 0);

  const reportText = generateReportText({
    items,
    transactions,
    totalBudget,
    sessionBudget,
    parsedReceipts,
    feeFlags: effectiveFeeFlags,
  });

  const structuredReport = useMemo(
    () =>
      buildScannedAuditReportData({
        reportType: 'audit-panel-report',
        parsedReceipts,
        feeFlags: effectiveFeeFlags,
        items,
        transactions,
        savedAudits,
        totalBudget,
        sessionBudget,
      }),
    [parsedReceipts, effectiveFeeFlags, items, transactions, savedAudits, totalBudget, sessionBudget]
  );

  const flashRecent = (fmt: 'json' | 'csv' | 'text' | 'html') => {
    setRecentExport(fmt);
    window.setTimeout(() => {
      setRecentExport((prev) => (prev === fmt ? null : prev));
    }, 2000);
  };

  const handleExportJson = () => {
    setExporting('json');
    window.setTimeout(() => {
      downloadAuditReportFile({
        report: structuredReport,
        format: 'json',
        scopeLabel: 'scanned-audit-report',
      });
      setExporting(null);
      flashRecent('json');
    }, 150);
  };

  const handleExportCsv = () => {
    setExporting('csv');
    window.setTimeout(() => {
      downloadAuditReportFile({
        report: structuredReport,
        format: 'csv',
        scopeLabel: 'scanned-audit-report',
      });
      setExporting(null);
      flashRecent('csv');
    }, 150);
  };

  const handleExportText = () => {
    setExporting('text');
    window.setTimeout(() => {
      downloadTextReport(reportText);
      setExporting(null);
      flashRecent('text');
    }, 250);
  };

  const handleExportHtml = () => {
    setExporting('html');
    window.setTimeout(() => {
      downloadHtmlReport(reportText);
      setExporting(null);
      flashRecent('html');
    }, 250);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[var(--accent-primary-soft)] border border-[var(--accent-border)] text-[var(--accent-ink)] flex items-center justify-center">
          <FileText className="w-4 h-4" strokeWidth={2.25} />
        </div>
        <div>
          <h3 className="font-display text-[15px] font-bold text-[var(--text-primary)] tracking-tight">
            Export Audit Report
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Download structured JSON, CSV, text, or printable HTML records
          </p>
        </div>
      </div>

      {/* Hairline Quick Stats */}
      <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] py-2.5">
        <div className="text-center px-2">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Cart Value
          </p>
          <p className="text-sm font-bold font-mono tabular-nums text-[var(--text-primary)] mt-0.5">
            ₹{formatCurrency(cartTotal)}
          </p>
        </div>
        <div className="text-center px-2">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Receipts
          </p>
          <p className="text-sm font-bold font-mono tabular-nums text-[var(--accent-ink)] mt-0.5">
            {parsedReceipts.length}
          </p>
        </div>
        <div className="text-center px-2">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Fee Exposure
          </p>
          <p className="text-sm font-bold font-mono tabular-nums text-[var(--accent-success-ink)] mt-0.5">
            ₹{formatCurrency(totalFees)}
          </p>
        </div>
      </div>

      {/* Structured & Printable Export Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleExportJson}
          disabled={exporting !== null}
          className={`py-2.5 px-3.5 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-2 border transition-colors ${
            recentExport === 'json'
              ? 'bg-[var(--accent-success-soft)] text-[var(--accent-success-ink)] border-[var(--accent-success-border)]'
              : 'bg-[var(--accent-primary-soft)] hover:bg-[var(--accent-primary-soft-hover)] text-[var(--accent-ink)] border-[var(--accent-border)]'
          }`}
        >
          {exporting === 'json' ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.25} />
          ) : recentExport === 'json' ? (
            <Check className="w-4 h-4" strokeWidth={2.5} />
          ) : (
            <FileJson className="w-4 h-4" strokeWidth={2.25} />
          )}
          {recentExport === 'json' ? 'JSON Saved' : 'Export .JSON'}
        </button>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={exporting !== null}
          className={`py-2.5 px-3.5 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-2 border transition-colors ${
            recentExport === 'csv'
              ? 'bg-[var(--accent-success-soft)] text-[var(--accent-success-ink)] border-[var(--accent-success-border)]'
              : 'bg-[var(--accent-primary-soft)] hover:bg-[var(--accent-primary-soft-hover)] text-[var(--accent-ink)] border-[var(--accent-border)]'
          }`}
        >
          {exporting === 'csv' ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.25} />
          ) : recentExport === 'csv' ? (
            <Check className="w-4 h-4" strokeWidth={2.5} />
          ) : (
            <FileSpreadsheet className="w-4 h-4" strokeWidth={2.25} />
          )}
          {recentExport === 'csv' ? 'CSV Saved' : 'Export .CSV'}
        </button>

        <button
          type="button"
          onClick={handleExportText}
          disabled={exporting !== null}
          className="btn-secondary py-2.5 px-3.5 text-[12.5px] flex items-center justify-center gap-2"
        >
          {exporting === 'text' ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.25} />
          ) : recentExport === 'text' ? (
            <Check className="w-4 h-4 text-[var(--accent-success-ink)]" strokeWidth={2.5} />
          ) : (
            <Download className="w-4 h-4" strokeWidth={2.25} />
          )}
          {recentExport === 'text' ? 'TXT Saved' : 'Export .TXT'}
        </button>

        <button
          type="button"
          onClick={handleExportHtml}
          disabled={exporting !== null}
          className="btn-secondary py-2.5 px-3.5 text-[12.5px] flex items-center justify-center gap-2"
        >
          {exporting === 'html' ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.25} />
          ) : recentExport === 'html' ? (
            <Check className="w-4 h-4 text-[var(--accent-success-ink)]" strokeWidth={2.5} />
          ) : (
            <FileDown className="w-4 h-4" strokeWidth={2.25} />
          )}
          {recentExport === 'html' ? 'HTML Saved' : 'Export .HTML'}
        </button>
      </div>

      {/* Preview Toggle */}
      <button
        type="button"
        onClick={() => setShowPreview(!showPreview)}
        className="w-full text-[12.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center justify-center gap-1.5 py-1.5"
      >
        <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.25} />
        {showPreview ? 'Hide preview' : 'Preview report'}
      </button>

      {showPreview && (
        <div className="space-y-2">
          <div className="flex items-center justify-end gap-1.5" role="group" aria-label="Preview format">
            <button
              type="button"
              onClick={() => setPreviewFormat('summary')}
              aria-pressed={previewFormat === 'summary'}
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border transition-colors ${
                previewFormat === 'summary'
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-ink)] border-[var(--accent-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              Summary
            </button>
            <button
              type="button"
              onClick={() => setPreviewFormat('json')}
              aria-pressed={previewFormat === 'json'}
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border transition-colors ${
                previewFormat === 'json'
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-ink)] border-[var(--accent-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              JSON Structure
            </button>
          </div>
          <div className="surface-well p-3.5 max-h-72 overflow-y-auto scrollbar-thin">
            <pre className="text-[12px] leading-relaxed text-[var(--text-secondary)] font-mono whitespace-pre-wrap break-words">
              {previewFormat === 'json'
                ? serializeScannedAuditJson(structuredReport)
                : reportText}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
