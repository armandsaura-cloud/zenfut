import type { CSSProperties } from 'react';
import type { PageId } from '../../pages/registry';
import homeArt from '../../assets/nav/home.webp';
import playersArt from '../../assets/nav/players.webp';
import sbcsArt from '../../assets/nav/sbcs.webp';
import ltmArt from '../../assets/nav/ltm.webp';
import gen0 from '../../assets/nav/gen-0.webp';
import gen1 from '../../assets/nav/gen-1.webp';
import gen2 from '../../assets/nav/gen-2.webp';
import gen3 from '../../assets/nav/gen-3.webp';
import gen4 from '../../assets/nav/gen-4.webp';
import gen5 from '../../assets/nav/gen-5.webp';
import evo0 from '../../assets/nav/evo-0.webp';
import evo1 from '../../assets/nav/evo-1.webp';
import evo2 from '../../assets/nav/evo-2.webp';
import draft0 from '../../assets/nav/draft-0.webp';
import draft1 from '../../assets/nav/draft-1.webp';
import draft2 from '../../assets/nav/draft-2.webp';
import draft3 from '../../assets/nav/draft-3.webp';
import draft4 from '../../assets/nav/draft-4.webp';
import { GearArt, TargetArt } from './NavArt';

interface Props {
  id: PageId;
}

/**
 * Section icon = a dark glass tile (rounded, thin border, inner shadow) with artwork inside, animated "Apple UI Moments"
 * style. The active tile loops (light travelling round its border + the art's micro-animation); the others play on
 * hover / focus / press. Artwork cut out of the APK (src/assets/nav/*.webp, bundled so it works offline and in the web
 * build without depending on the data updates): Jugadores = ic_cards_count, SBCs = ic_sbc. User's choices
 * (28-11-2026): Inicio = the app's own «Z» coin (build/icon.png without its background), LTM = Ngumoha's LTM card design
 * left empty (no art, no stats; frame + pattern rebuilt from ltm_80376).
 * User's choice (29-11-2026): Generador (black/gold ball with crown), Evos (gold DNA helix) and Draft (gold "Draft"
 * trophy) are renders shown from several angles (design/nav_{ball,dna,trophy}_sheet.webp, cropped + background-keyed
 * into src/assets/nav/{gen,evo,draft}-N.webp). They are a stack of frames that crossfade in a loop = the object turns
 * (CSS keyframes in popartTiles.css, staggered by --i of --n; static first frame at rest / reduced motion). The
 * DNA plays 0-1-2-1 so the turn reverses. Objetivos (target + dart) and Configuración (gear) have no usable drawable:
 * drawn in NavArt.tsx.
 */
const IMAGE_ART: Partial<Record<PageId, string>> = {
  home: homeArt, players: playersArt, sbcs: sbcsArt, ltm: ltmArt,
};

const TURN_FRAMES: Partial<Record<PageId, readonly string[]>> = {
  generator: [gen0, gen1, gen2, gen3, gen4, gen5],
  evos: [evo0, evo1, evo2, evo1],
  draft: [draft0, draft1, draft2, draft3, draft4],
};

function ImageArt({ id, src }: { id: PageId; src: string }) {
  const mask = { '--art': `url(${src})` } as CSSProperties;
  return (
    <>
      {id === 'players' && <img className="pa-art pa-art-back" src={src} alt="" draggable={false} />}
      <img className="pa-art" src={src} alt="" draggable={false} />
      <span className="pa-sheen" style={mask}><i /></span>
    </>
  );
}

function TurnArt({ frames }: { frames: readonly string[] }) {
  return (
    <>
      {frames.map((src, i) => (
        <img key={i} className="pa-art pa-frame" src={src} alt="" draggable={false} style={{ '--i': i } as CSSProperties} />
      ))}
    </>
  );
}

export function NavIcon({ id }: Props) {
  const src = IMAGE_ART[id];
  const frames = TURN_FRAMES[id];
  return (
    <span className={`nav-tile pa-tile-${id}${frames ? ' pa-turn' : ''}`} aria-hidden="true">
      <span className="nav-tile-face" />
      <span className="pa-art-box">
        {frames ? <TurnArt frames={frames} /> : src ? <ImageArt id={id} src={src} /> : id === 'settings' ? <GearArt /> : <TargetArt />}
      </span>
    </span>
  );
}
