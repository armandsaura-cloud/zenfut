import { Card } from '../../components/Card';
import type { DataBundle, Player, SbcReward } from '../../data/types';
import { cardBgUrl, hideOnError, rewardUrl } from '../../lib/cards/assets';
import { rewardView } from '../../lib/sbc/rewardText';

const REWARD_CARD_WIDTH = 64;
const COMPACT_CARD_WIDTH = 44;

interface Props { title: string; note?: string; rewards: readonly SbcReward[]; data: DataBundle;
  /** Smaller art and tighter rows, for narrow side columns. */
  compact?: boolean;
  /** When given, the reward cards open this (the player sheet); otherwise they are plain pictures. */
  onOpenCard?: (card: Player) => void }

/** Rewards with the game's pack art (or the actual reward card), official name and a Spanish description. */
export function RewardList({ title, note, rewards, data, compact = false, onOpenCard }: Props) {
  if (!rewards.length) return null;
  return (
    <section className="sbc-card panel" aria-label={title}>
      <h2 className="gen-h2">{title}</h2>
      {note && <p className="sbc-muted">{note}</p>}
      <ul className={`sbc-rewards${compact ? ' compact' : ''}`}>
        {rewards.map((r, i) => {
          const v = rewardView(r, data.rewards, data.lookups, data.byId);
          return (
            <li key={`${r.type}-${i}`} className="sbc-reward">
              <span className="sbc-reward-art">
                {v.cards[0] ? (
                  <Card player={v.cards[0]} style={data.cardStyles[v.cards[0].cardBg]} width={compact ? COMPACT_CARD_WIDTH : REWARD_CARD_WIDTH} interactive={false} onClick={onOpenCard} />
                ) : v.img ? (
                  <img src={rewardUrl(v.img)} alt="" loading="lazy" onError={hideOnError} />
                ) : v.cardBg ? (
                  <img className="sbc-reward-bg" src={cardBgUrl(v.cardBg)} alt="" loading="lazy" onError={hideOnError} />
                ) : null}
              </span>
              <span className="sbc-reward-text">
                <b>{v.title}{v.amount && <em> {v.amount}</em>}</b>
                {v.detail && <span>{v.detail}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
