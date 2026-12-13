'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText } from 'lucide-react';
import {
  exportResultsAsCsv,
  exportResultsAsPdf,
  exportResultsAsXlsx,
  ExportSessionPayload,
} from '@/lib/exportResults';

interface ExportMenuProps {
  payload: ExportSessionPayload;
  disabled?: boolean;
}

export function ExportMenu({ payload, disabled = false }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busyFormat, setBusyFormat] = useState<'csv' | 'xlsx' | 'pdf' | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  function triggerExport(format: 'csv' | 'xlsx' | 'pdf') {
    setBusyFormat(format);
    setOpen(false);
    try {
      if (format === 'csv') {
        exportResultsAsCsv(payload);
      } else if (format === 'xlsx') {
        exportResultsAsXlsx(payload);
      } else {
        exportResultsAsPdf(payload);
      }
    } finally {
      setBusyFormat(null);
    }
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled || busyFormat !== null}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-10 items-center gap-2 rounded-control bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
      >
        <Download className="h-4 w-4" />
        <span>
          {busyFormat ? `Exporting ${busyFormat.toUpperCase()}...` : 'Export Results'}
        </span>
        <ChevronDown className="h-4 w-4" />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-52 rounded-card border border-hairline bg-surface p-1.5 shadow-lg">
          <button
            type="button"
            onClick={() => triggerExport('csv')}
            className="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-brand" />
            <div>
              <p className="font-semibold">CSV (.csv)</p>
              <p className="text-[11px] text-ink-muted">UTF-8 BOM spreadsheet</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => triggerExport('xlsx')}
            className="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <div>
              <p className="font-semibold">Excel (.xlsx)</p>
              <p className="text-[11px] text-ink-muted">Rankings + Summary sheets</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => triggerExport('pdf')}
            className="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-red-600" />
            <div>
              <p className="font-semibold">PDF Report (.pdf)</p>
              <p className="text-[11px] text-ink-muted">Print-ready A4 table</p>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
