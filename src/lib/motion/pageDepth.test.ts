import { describe, expect, it } from 'vitest';
import { holdPageLayer, releasePageLayer } from './pageDepth';

function fakeRoot(initial: Record<string, string> = {}) {
  const props = new Map(Object.entries(initial));
  return {
    props,
    style: {
      setProperty: (name: string, value: string | null) => { props.set(name, value ?? ''); },
      removeProperty: (name: string) => { const old = props.get(name) ?? ''; props.delete(name); return old; },
    },
  };
}

describe('page layer of the lifted-card transitions', () => {
  it('promotes the page before it is scaled', () => {
    const root = fakeRoot();
    holdPageLayer(root);
    expect(root.props.get('will-change')).toBe('transform');
  });

  it('clears the hint and every transform the run left', () => {
    const root = fakeRoot({ 'will-change': 'transform', transform: 'scale(0.965)', 'transform-origin': '50% 50%', color: 'red' });
    releasePageLayer(root);
    expect([...root.props.keys()]).toEqual(['color']);
  });

  it('ignores a missing root', () => {
    expect(() => { holdPageLayer(null); releasePageLayer(null); }).not.toThrow();
  });
});
