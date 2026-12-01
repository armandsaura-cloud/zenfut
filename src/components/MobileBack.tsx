/** Scrolls the page area back to the top (after switching between a list and its detail on a phone). */
export function scrollMainTop(): void {
  document.querySelector('.app-main')?.scrollTo({ top: 0 });
}

interface Props {
  label: string;
  onBack: () => void;
}

/** "‹ SBCs": returns from a detail to its list. Only shown on narrow screens (styles/mobile.css); desktop shows both at once. */
export function MobileBack({ label, onBack }: Props) {
  return (
    <button type="button" className="mobile-back" onClick={() => { onBack(); scrollMainTop(); }}>
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2L3.5 6l4 4" /></svg>
      {label}
    </button>
  );
}
