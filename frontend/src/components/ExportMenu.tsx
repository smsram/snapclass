'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  const [menuPos, setMenuPos] = useState<{ top: number; right: number }>({
    top: 0,
    right: 16,
  });

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updateMenuPosition = useCallback(() => {
    if (!buttonRef.current || typeof window === 'undefined') return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuEstimatedHeight = 188;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= menuEstimatedHeight || spaceBelow >= rect.top
        ? rect.bottom + 8
        : Math.max(8, rect.top - menuEstimatedHeight - 8);
    const right = Math.max(8, window.innerWidth - rect.right);
    setMenuPos({ top, right });
  }, []);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();

    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', updateMenuPosition, true);
    window.addEventListener('resize', updateMenuPosition);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', updateMenuPosition, true);
      window.removeEventListener('resize', updateMenuPosition);
    };
  }, [open, updateMenuPosition]);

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
    <div className="relative inline-block overflow-visible">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled || busyFormat !== null}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-10 items-center gap-2 rounded-control bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
      >
        <Download className="h-4 w-4" />
        <span>
          {busyFormat ? `Exporting ${busyFormat.toUpperCase()}...` : 'Export Results'}
        </span>
        <ChevronDown className="h-4 w-4" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              right: `${menuPos.right}px`,
            }}
            className="z-50 w-56 rounded-card border border-hairline bg-surface p-1.5 shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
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
              role="menuitem"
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
              role="menuitem"
              onClick={() => triggerExport('pdf')}
              className="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 text-red-600" />
              <div>
                <p className="font-semibold">PDF Report (.pdf)</p>
                <p className="text-[11px] text-ink-muted">Print-ready A4 table</p>
              </div>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
