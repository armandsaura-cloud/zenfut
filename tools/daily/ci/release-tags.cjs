/**
 * Reads `gh release list --json tagName` on stdin; prints the tags that start with "datos-", newest first, one per line.
 * (The tag is datos-YYYYMMDD-HHMM in UTC, so the text order is the time order.) Anything else on stdin is an error.
 */
const PREFIX = 'datos-';
const TAG_RX = /^datos-[0-9]{8}-[0-9]{4}(-[0-9]{2})?$/;

let text = '';
process.stdin.setEncoding('utf-8');
process.stdin.on('data', (chunk) => { text += chunk; });
process.stdin.on('end', () => {
  try {
    const list = JSON.parse(text);
    if (!Array.isArray(list)) throw new Error('la lista de releases no es un array');
    const tags = list.map((r) => r && r.tagName).filter((t) => typeof t === 'string' && t.startsWith(PREFIX) && TAG_RX.test(t));
    process.stdout.write(tags.sort().reverse().map((t) => `${t}\n`).join(''));
  } catch (err) {
    process.stderr.write(`release-tags: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
});
