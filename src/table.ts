export function formatNumber(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) {
    return '-';
  }
  return value.toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals });
}

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) {
    return '-';
  }
  const abs = Math.abs(value);
  if (abs >= 1e9) return (value / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return (value / 1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return (value / 1e3).toFixed(1) + 'K';
  return formatNumber(value, 2);
}

export function formatPx(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return '-';
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return String(value);
  }
  const decimals = n >= 1000 ? 2 : n >= 1 ? 4 : 6;
  return n.toLocaleString('en-GB', { maximumFractionDigits: decimals });
}

export function formatFunding(value: string | undefined): string {
  if (value === undefined) {
    return '-';
  }
  const pct = Number(value) * 100;
  if (!Number.isFinite(pct)) {
    return '-';
  }
  return (pct > 0 ? '+' : '') + pct.toFixed(4) + '%';
}

export function formatTime(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(11, 23);
}

export function shortAddress(address: string | null | undefined): string {
  if (!address) {
    return '-';
  }
  return address.length > 12 ? address.slice(0, 6) + '...' + address.slice(-4) : address;
}

export function padTable(rows: string[][], rightAlign: number[] = []): string {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      widths[i] = Math.max(widths[i] ?? 0, cell.length);
    });
  }
  return rows
    .map((row) =>
      row
        .map((cell, i) => {
          const width = widths[i] ?? 0;
          if (i === row.length - 1 && !rightAlign.includes(i)) {
            return cell;
          }
          return rightAlign.includes(i) ? cell.padStart(width) : cell.padEnd(width);
        })
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}
