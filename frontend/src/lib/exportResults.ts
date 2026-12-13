import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDurationMs } from './format';
import { ParticipantStatus } from './types';

export interface ExportParticipantRow {
  rank: number | null;
  student_name: string;
  roll_number: string;
  status: ParticipantStatus;
  correct_count: number;
  accuracy_percent: number;
  completion_time_ms: number | null;
  submitted_at: string | null;
}

export interface ExportSessionPayload {
  quizTitle: string;
  roomCode: string;
  roomName: string | null;
  createdAt: string;
  totalQuestions: number;
  participantCount: number;
  submittedCount: number;
  rows: ExportParticipantRow[];
}

function buildSafeFilenameBase(quizTitle: string, roomCode: string): string {
  const slug =
    quizTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'snapclass-results';
  return `${slug}-${roomCode}`;
}

function escapeCsvCell(value: string | number): string {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isSubmittedRow(status: ParticipantStatus): boolean {
  return status === 'submitted' || status === 'auto_submitted';
}

function formatStatusLabel(status: ParticipantStatus): string {
  if (status === 'submitted') return 'Submitted';
  if (status === 'auto_submitted') return 'Auto-Submitted';
  return 'In Progress';
}

function getSummaryMetrics(payload: ExportSessionPayload) {
  const submitted = payload.rows.filter((r) => isSubmittedRow(r.status));
  const avgScore =
    submitted.length > 0
      ? Number(
          (
            submitted.reduce((acc, r) => acc + r.correct_count, 0) / submitted.length
          ).toFixed(2)
        )
      : 0;
  const highestScore =
    submitted.length > 0
      ? Math.max(...submitted.map((r) => r.correct_count))
      : 0;
  const avgAccuracy =
    submitted.length > 0
      ? Math.round(
          submitted.reduce((acc, r) => acc + r.accuracy_percent, 0) / submitted.length
        )
      : 0;

  return {
    submittedCount: submitted.length,
    avgScore,
    highestScore,
    avgAccuracy,
  };
}

export function exportResultsAsCsv(payload: ExportSessionPayload): void {
  const headers = [
    'Rank',
    'Status',
    'Student Name',
    'Roll Number / ID',
    'Score',
    'Total Questions',
    'Accuracy (%)',
    'Completion Time',
    'Submitted At',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of payload.rows) {
    const done = isSubmittedRow(row.status);
    lines.push(
      [
        row.rank ?? '-',
        formatStatusLabel(row.status),
        row.student_name,
        row.roll_number,
        done ? row.correct_count : 0,
        payload.totalQuestions,
        done ? row.accuracy_percent : 0,
        done ? formatDurationMs(row.completion_time_ms) : 'In Progress',
        row.submitted_at ? new Date(row.submitted_at).toISOString() : '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${buildSafeFilenameBase(payload.quizTitle, payload.roomCode)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportResultsAsXlsx(payload: ExportSessionPayload): void {
  const wb = XLSX.utils.book_new();
  const metrics = getSummaryMetrics(payload);
  const displayRoom = payload.roomName
    ? `${payload.roomName} (${payload.roomCode})`
    : `Room #${payload.roomCode}`;

  const rankingsRows = payload.rows.map((row) => {
    const done = isSubmittedRow(row.status);
    return [
      row.rank ?? '-',
      formatStatusLabel(row.status),
      row.student_name,
      row.roll_number,
      done ? row.correct_count : 0,
      payload.totalQuestions,
      done ? `${row.accuracy_percent}%` : '0%',
      done ? formatDurationMs(row.completion_time_ms) : 'In Progress',
      row.submitted_at ? new Date(row.submitted_at).toLocaleString() : '—',
    ];
  });

  const rankingsSheet = XLSX.utils.aoa_to_sheet([
    [
      'Rank',
      'Status',
      'Student Name',
      'Roll Number / ID',
      'Score',
      'Total Questions',
      'Accuracy',
      'Completion Time',
      'Submitted At',
    ],
    ...rankingsRows,
  ]);
  rankingsSheet['!cols'] = [
    { wch: 8 },
    { wch: 16 },
    { wch: 24 },
    { wch: 18 },
    { wch: 10 },
    { wch: 15 },
    { wch: 12 },
    { wch: 16 },
    { wch: 24 },
  ];

  const summarySheet = XLSX.utils.aoa_to_sheet([
    ['Field', 'Value'],
    ['Quiz Title', payload.quizTitle],
    ['Room', displayRoom],
    ['Room Code', payload.roomCode],
    ['Date', new Date(payload.createdAt).toLocaleString()],
    ['Total Questions', payload.totalQuestions],
    ['Total Participants', payload.participantCount],
    ['Submitted Participants', metrics.submittedCount],
    ['Average Score', `${metrics.avgScore} / ${payload.totalQuestions} (${metrics.avgAccuracy}%)`],
    ['Highest Score', `${metrics.highestScore} / ${payload.totalQuestions}`],
  ]);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 44 }];

  XLSX.utils.book_append_sheet(wb, rankingsSheet, 'Rankings');
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Session Summary');

  XLSX.writeFile(
    wb,
    `${buildSafeFilenameBase(payload.quizTitle, payload.roomCode)}.xlsx`
  );
}

export function exportResultsAsPdf(payload: ExportSessionPayload): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 40;
  const metrics = getSummaryMetrics(payload);
  const displayRoom = payload.roomName
    ? `${payload.roomName} (#${payload.roomCode})`
    : `Room #${payload.roomCode}`;

  // Top Header Block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text('SnapClass', marginX, 46);

  const snapW = doc.getTextWidth('SnapClass');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text('Session Results Report', marginX + snapW + 10, 46);

  // Subtle top accent divider
  doc.setDrawColor(29, 99, 237);
  doc.setLineWidth(1.5);
  doc.line(marginX, 58, pageWidth - marginX, 58);

  // Quiz Title & Metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(payload.quizTitle, pageWidth - marginX * 2);
  doc.text(titleLines, marginX, 82);

  const afterTitleY = 82 + titleLines.length * 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${displayRoom}   •   ${new Date(payload.createdAt).toLocaleString()}`,
    marginX,
    afterTitleY
  );

  // Summary metrics bar
  const boxY = afterTitleY + 14;
  const boxW = pageWidth - marginX * 2;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.75);
  doc.roundedRect(marginX, boxY, boxW, 44, 6, 6, 'FD');

  const cols = [
    {
      label: 'TOTAL STUDENTS',
      value: `${metrics.submittedCount} submitted / ${payload.participantCount} joined`,
    },
    {
      label: 'AVERAGE SCORE',
      value: `${metrics.avgScore} / ${payload.totalQuestions} (${metrics.avgAccuracy}%)`,
    },
    {
      label: 'HIGHEST SCORE',
      value: `${metrics.highestScore} / ${payload.totalQuestions}`,
    },
  ];
  const colStep = boxW / cols.length;
  cols.forEach((col, i) => {
    const x = marginX + 14 + i * colStep;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(col.label, x, boxY + 16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(col.value, x, boxY + 33);
  });

  const tableRows = payload.rows.map((row) => {
    const done = isSubmittedRow(row.status);
    const suffix = row.status === 'auto_submitted' ? ' (Auto)' : '';
    return [
      row.rank !== null ? `#${row.rank}` : '—',
      `${row.student_name}${suffix}`,
      row.roll_number,
      done
        ? `${row.correct_count} / ${payload.totalQuestions} (${row.accuracy_percent}%)`
        : 'In Progress',
      done ? formatDurationMs(row.completion_time_ms) : '—',
    ];
  });

  autoTable(doc, {
    startY: boxY + 58,
    margin: { left: marginX, right: marginX, top: 44, bottom: 48 },
    showHead: 'everyPage',
    head: [['Rank', 'Student Name', 'Roll No / ID', 'Score', 'Time Taken']],
    body: tableRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
      cellPadding: { top: 7, right: 8, bottom: 7, left: 8 },
    },
    headStyles: {
      fillColor: [29, 99, 237],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 48, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 105 },
      3: { cellWidth: 100, halign: 'right' },
      4: { cellWidth: 80, halign: 'right' },
    },
  });

  // Add "Page X of Y" footer across every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated by SnapClass • ${payload.roomCode}`,
      marginX,
      pageHeight - 24
    );
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 24,
      { align: 'right' }
    );
  }

  doc.save(`${buildSafeFilenameBase(payload.quizTitle, payload.roomCode)}.pdf`);
}
