/** Tiny hyperscript helper + a few DOM utilities. No framework, no virtual DOM. */

export type Child = Node | string | number | null | undefined | false | readonly Child[];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHandler = (ev: any) => void;

export interface Props {
  class?: string;
  text?: string;
  style?: string;
  dataset?: Record<string, string>;
  [attr: string]: unknown;
}

/** Create an element. `onClick` style props become listeners; `true` booleans become empty attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) applyProps(el, props);
  append(el, children);
  return el;
}

function applyProps(el: HTMLElement, props: Props): void {
  for (const key in props) {
    const v = props[key];
    if (v === undefined || v === null || v === false) continue;
    if (key === 'class') el.className = v as string;
    else if (key === 'text') el.textContent = v as string;
    else if (key === 'style') el.setAttribute('style', v as string);
    else if (key === 'dataset') Object.assign(el.dataset, v as Record<string, string>);
    else if (key.length > 2 && key.startsWith('on') && key.charCodeAt(2) < 97) {
      el.addEventListener(key.slice(2).toLowerCase(), v as AnyHandler);
    } else if (key === 'value' && 'value' in el) {
      (el as HTMLInputElement).value = String(v);
    } else el.setAttribute(key, v === true ? '' : String(v));
  }
}

export function append(el: Node, children: readonly Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c as readonly Child[]);
    else if (typeof c === 'string' || typeof c === 'number') el.appendChild(document.createTextNode(String(c)));
    else el.appendChild(c as Node);
  }
}

/** Replace all children of `el`. */
export function replaceChildren(el: Element, ...children: Child[]): void {
  el.textContent = '';
  append(el, children);
}

/** Inline SVG icon from the trusted static icon table (never user content). */
export function svg(markup: string, cls = 'sc-icon'): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = cls;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = markup;
  return span;
}

/** A <kbd> keycap. */
export function kbd(label: string, wide = false): HTMLElement {
  return h('kbd', { class: wide ? 'sc-kbd sc-kbd--wide' : 'sc-kbd' }, label);
}

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const isTouchOnly = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;

/** Stop keyboard events typed into form controls from reaching game key handlers on window/document. */
export function isolateKeys(el: HTMLElement): void {
  const stop = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
  };
  el.addEventListener('keydown', stop);
  el.addEventListener('keyup', stop);
}
