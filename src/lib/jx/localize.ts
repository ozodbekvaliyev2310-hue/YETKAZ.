import { hasDict, tr } from '../i18n';

const ATTRS = ['placeholder', 'title', 'alt', 'aria-label', 'data-l', 'label'];
type P = Record<string, unknown>;

/** Har bir teg yaratilayotganda ichidagi tayyor matn lug'atdan o'tadi. O'zbekchada hech narsa qilmaydi */
export function localize(type: unknown, props: P): P {
  if (!hasDict() || !props || type === 'script' || type === 'style' || 'data-raw' in props) return props;
  let out = props;
  const set = (k: string, v: unknown) => { if (v !== out[k]) { if (out === props) out = { ...props }; out[k] = v; } };
  const c = props.children;
  if (typeof c === 'string') {
    if (type === 'option' && props.value === undefined) set('value', c); // tanlov qiymati o'zbekcha qoladi
    set('children', tr(c));
  } else if (Array.isArray(c) && c.some((x) => typeof x === 'string')) {
    const n = c.map((x) => (typeof x === 'string' ? tr(x) : x));
    if (n.some((x, i) => x !== c[i])) set('children', n);
  }
  if (typeof type === 'string' || 'href' in props) for (const k of ATTRS) if (typeof props[k] === 'string') set(k, tr(props[k] as string));
  return out;
}
