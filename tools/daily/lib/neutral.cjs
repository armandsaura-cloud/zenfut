/**
 * The published data must be neutral: no file of a package may carry the names of the game or of this project's origin.
 * The words are assembled from pieces so this very file stays clean when the repository is searched for them.
 */
const FORBIDDEN = new RegExp([['mad', 'fut'], ['triv', 'ela']].map((parts) => parts.join('')).join('|'), 'i');

/** Paths (with the byte offset of the first hit, never the text itself) of the files that contain a forbidden word. */
function findForbidden(files) {
  const hits = [];
  for (const [path, bytes] of files) {
    const match = FORBIDDEN.exec(Buffer.from(bytes).toString('latin1'));
    if (match) hits.push(`${path} (posición ${match.index})`);
  }
  return hits;
}

module.exports = { FORBIDDEN, findForbidden };
