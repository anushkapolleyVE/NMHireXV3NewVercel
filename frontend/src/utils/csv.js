// Build a CSV file from rows and download it in the browser.

const FORMULA_START = /^[=+\-@\t\r]/;

const escapeCell = (value, { asText = false } = {}) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (asText && text) {
    // Keep long numbers such as phone numbers as text, so Excel does not show 9.19E+11
    return `"=""${text.replace(/"/g, '""""')}"""`;
  }
  // Stop spreadsheet apps from running cell text that looks like a formula
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// columns: [{ header, value: row => any, asText?: boolean }]
export const downloadCsv = (filename, columns, rows) => {
  const lines = [
    columns.map((column) => escapeCell(column.header)).join(','),
    ...rows.map((row) => columns.map((column) => escapeCell(column.value(row), column)).join(',')),
  ];
  // The byte-order mark makes Excel read names with special characters correctly
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
