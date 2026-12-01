import type { BestTag } from '../../engine/bestPool';

/** Short label drawn over a Best card: which evo made it, or that it is an LTM card at its maximum. */
export function bestTagLabel(tag: BestTag): string {
  if (tag.kind === 'ltm') return 'LTM máx';
  return `Evo: ${tag.evoName}`;
}

/** Longer line of the "Evos y LTM usadas" list: "Lukeba → German Defender (nivel máximo)". */
export function bestTagLine(name: string, tag: BestTag): string {
  if (tag.kind === 'ltm') return `${name} · LTM a su media máxima (${tag.rating})`;
  if (tag.kind === 'elite') return `${name} → evo élite ${tag.evoName} (nivel final)`;
  return `${name} → ${tag.evoName} (nivel máximo)`;
}

/** Notice above the Best tiles while some plantillas are missing: being generated now, or waiting for the next daily update. */
export function bestProgressNotice(done: number, total: number, computing: boolean): string {
  return computing
    ? `Se están generando las plantillas Best (${done}/${total}). Puede tardar un rato; van apareciendo a medida que terminan.`
    : `Faltan ${total - done} de ${total} plantillas Best: se calculan con la actualización diaria de datos y aparecerán aquí.`;
}
