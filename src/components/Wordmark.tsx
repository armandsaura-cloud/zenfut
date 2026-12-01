/** "ZENFUT" brand wordmark: heavy italic text with a gold gradient (CSS text stays crisp at any size). */
export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`wordmark ${className}`.trim()} aria-label="ZENFUT">ZENFUT</span>;
}
