import type { SyntheticEvent } from 'react';
import { hideOnError, sbcBadgeFallbackUrl, sbcBadgeUrl } from '../lib/cards/assets';

interface Props {
  badge: string;
  size: number;
  lazy?: boolean;
}

/** SBC badge: tries the bundled drawable, then the club/nation/league crest, then hides. */
export function SbcBadge({ badge, size, lazy }: Props) {
  const fallback = sbcBadgeFallbackUrl(badge);
  const onError = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (fallback !== null && img.dataset.fallbackTried !== '1') {
      img.dataset.fallbackTried = '1';
      img.src = fallback;
      return;
    }
    hideOnError(e);
  };
  return (
    <img
      key={badge} src={sbcBadgeUrl(badge)} alt="" width={size} height={size}
      loading={lazy ? 'lazy' : undefined} onError={onError}
    />
  );
}
