/**
 * QR code layout, kept free of React so it can be tested on its own.
 * The drawing component (QrCode.tsx) only places the rectangles this returns.
 */
import qrcode from 'qrcode-generator';

/** Medium error correction: a code with a smudge or a screen glare still scans. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const rows: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) row.push(qr.isDark(r, c));
    rows.push(row);
  }
  return rows;
}

export interface QrRun {
  row: number;
  col: number;
  len: number;
}

/** Joins neighbouring dark squares in a row into one bar, so a code needs a few hundred shapes, not a thousand. */
export function qrRuns(matrix: boolean[][]): QrRun[] {
  const runs: QrRun[] = [];
  matrix.forEach((cells, row) => {
    let start = -1;
    for (let col = 0; col <= cells.length; col++) {
      const dark = col < cells.length && cells[col];
      if (dark && start < 0) start = col;
      if (!dark && start >= 0) {
        runs.push({ row, col: start, len: col - start });
        start = -1;
      }
    }
  });
  return runs;
}

/** Empty border, in squares, that scanners need around the code. */
export const QUIET_ZONE = 4;
