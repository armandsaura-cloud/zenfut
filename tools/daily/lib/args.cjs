/** Tiny argument parser: `--flag`, `--name value`, and positional words. Unknown flags are an error (typos must not go unnoticed). */
function parseArgs(argv, { values = [], flags = [] }) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (flags.includes(name)) out[name] = true;
    else if (values.includes(name)) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`--${name} necesita un valor`);
      out[name] = argv[++i];
    } else throw new Error(`opción desconocida: --${name}`);
  }
  return out;
}

module.exports = { parseArgs };
