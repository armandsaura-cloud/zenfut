import type { Formation } from '../../data/types';
import { MAX_TEAM_CHEM } from '../../engine/chemistry';
import { isTeamBonus, meetsTeamBonus } from '../../engine/fatal';
import type { GeneratorInput, SquadOption } from '../../engine/optimizer';
import { formatSigned } from '../../lib/generator/generatorForm';
import { formatPct, teamBonusText } from '../../lib/generator/generatorView';

const MODE_LABELS = { sim: 'Fatal Sim', myclub: 'Fatal My Club' } as const;

interface Props {
  option: SquadOption;
  input: GeneratorInput;
  /** Formation of the squad; picked automatically when input.formation is null. */
  formation: Formation;
  formationsTried: number;
}

interface RateProps { tone: 'win' | 'draw' | 'loss'; label: string; value: number }

const Rate = ({ tone, label, value }: RateProps) => (
  <div className={`gen-rate ${tone}`}>
    <dt>{label}</dt>
    <dd>{formatPct(value)}</dd>
  </div>
);

/** Win / draw / loss as one proportional bar with the three percentages under it. */
function Rates({ stats }: { stats: SquadOption['stats'] }) {
  const pct = (v: number) => `${Math.max(0, v) * 100}%`;
  return (
    <div className="gen-stat gen-wdlbox">
      <div className="gen-wdl-bar" aria-hidden="true">
        <span className="win" style={{ width: pct(stats.win) }} />
        <span className="draw" style={{ width: pct(stats.draw) }} />
        <span className="loss" style={{ width: pct(stats.loss) }} />
      </div>
      <dl className="gen-rates">
        <Rate tone="win" label="Victorias" value={stats.win} />
        <Rate tone="draw" label="Empates" value={stats.draw} />
        <Rate tone="loss" label="Derrotas" value={stats.loss} />
      </dl>
    </div>
  );
}

/** "+3 / 0 / +1" style stats of a bonus (ATA / CON / DEF). */
const statsText = (b: { att: number; ctl: number; def: number }) => `${formatSigned(b.att)} / ${formatSigned(b.ctl)} / ${formatSigned(b.def)}`;

/** Team bonuses of the run and whether this squad meets them. */
function TeamBonuses({ option, input }: { option: SquadOption; input: GeneratorInput }) {
  const team = input.bonuses.filter(isTeamBonus);
  if (!team.length) return null;
  return (
    <ul className="gen-stat gen-team-list" aria-label="Bonuses de plantilla">
      {team.map((b, i) => {
        const ok = meetsTeamBonus(option.players, b);
        return (
          // The list is fixed for a run (two identical rows are allowed), so the index is a stable key.
          <li key={i} className={ok ? 'ok' : 'off'}>
            <span aria-hidden="true">{ok ? '✓' : '✗'}</span>
            <span>
              <b>{teamBonusText(b)}</b> <small>ATA/CON/DEF {statsText(b)}</small>
              <span className="sr-only">{ok ? ': se cumple' : ': no se cumple'}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Totals for the squad: formation, chemistry, team rating, win / draw / loss rates, team bonuses, mode and rival level. */
export function SummaryPanel({ option, input, formation, formationsTried }: Props) {
  const full = option.chemistry >= MAX_TEAM_CHEM;
  const auto = input.formation === null;
  return (
    <section className="gen-summary" aria-label="Resumen de la plantilla">
      <div className="gen-tiles">
        <div className="gen-tile" title={auto ? `La mejor de ${formationsTried} formaciones (automática)` : undefined}>
          <span className="gen-stat-label">Formación</span>
          <b className="gen-stat-num">{formation.name}</b>
        </div>
        <div className="gen-tile">
          <span className="gen-stat-label">Química</span>
          <b className={`gen-stat-num${full ? ' ok' : ' warn'}`}>{option.chemistry}<small>/{MAX_TEAM_CHEM}</small></b>
        </div>
        <div className="gen-tile">
          <span className="gen-stat-label">Media</span>
          <b className="gen-stat-num">{option.rating}</b>
        </div>
      </div>
      <Rates stats={option.stats} />
      <TeamBonuses option={option} input={input} />
      <div className="gen-stat gen-meta">
        <span><em>Modo</em> {MODE_LABELS[input.mode]} · <em>Rival</em> cartas ≤ {input.opponentMaxOvr}{input.opponentMaxOvr >= 99 ? ' (todas)' : ''}</span>
        <span>
          <em>Margen</em> {option.stats.margin >= 0 ? '+' : ''}{option.stats.margin.toFixed(2)}
          {input.mode === 'sim' ? ' goles' : ' puntos'} por partido
        </span>
        <span className="gen-muted">
          {option.stats.matches.toLocaleString('es-ES')} partidos simulados{auto ? ` · mejor de ${formationsTried} formaciones` : ''}
        </span>
      </div>
      <p className="gen-legend">
        <i className="gen-diamonds"><i className="on" /><i className="on" /><i /></i>
        química · <b className="att">ATA</b> <b className="ctl">CON</b> <b className="def">DEF</b> efectivos en duelo (con bonus y química).
      </p>
    </section>
  );
}
