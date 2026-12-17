import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import './menu.css';

interface Props {
  label: ComponentChildren;
  /** The links and buttons it holds. */
  children: ComponentChildren;
  class?: string;
}

/**
 * A quiet button that opens a short list of actions (a disclosure, read as "collapsed" or "expanded"). It closes on a
 * click elsewhere, on a choice, or on Escape; the focus then goes back to the button rather than to a control that went
 * away. The list opens under the button, toward the side where it fits on the screen.
 */
export function Menu({ label, children, class: className }: Props) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Opened rightwards from the button, unless it would pass the end of the button's row or of the screen.
  const place = () => {
    const el = ref.current;
    const list = el?.open ? el.querySelector('.menu-list') : null;
    if (!el || !list) return;
    list.classList.remove('menu-end');
    const row = el.parentElement?.getBoundingClientRect().right ?? Infinity;
    if (list.getBoundingClientRect().right > Math.min(row, document.documentElement.clientWidth)) list.classList.add('menu-end');
  };
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key !== 'Escape' : el.contains(e.target as Node)) return;
      const inMenu = el.contains(document.activeElement);
      el.open = false;
      if (inMenu) el.querySelector('summary')?.focus();
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    addEventListener('resize', place);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
      removeEventListener('resize', place);
    };
  }, []);
  const chose = (e: MouseEvent) => {
    const el = ref.current;
    if (!el || !(e.target as Element).closest('a, button')) return;
    el.open = false;
    el.querySelector('summary')?.focus();
  };
  return (
    <details class={className ? `menu ${className}` : 'menu'} ref={ref} onToggle={place}>
      <summary class="button quiet">{label}</summary>
      <div class="menu-list" onClick={chose}>
        {children}
      </div>
    </details>
  );
}
