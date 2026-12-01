import qrcode from 'qrcode-generator';

export interface QrImage {
  /** Modules per side, quiet zone included. */
  size: number;
  /** SVG path (one 1x1 square per dark module). */
  path: string;
}

const QUIET_ZONE = 4;

/** A QR code for `text`, generated locally (no external service), error correction level M. */
export function qrImage(text: string): QrImage {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const count = qr.getModuleCount();
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) path += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }
  return { size: count + 2 * QUIET_ZONE, path };
}
