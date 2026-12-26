import { Fragment, jsxDEV as d, type JSXSource } from 'react/jsx-dev-runtime';
import { localize } from './localize';
import type { ElementType, Key, ReactElement } from 'react';

export { Fragment };
export type { JSX } from 'react/jsx-dev-runtime';
export const jsxDEV = (type: ElementType, props: Record<string, unknown>, key: Key | undefined, isStatic: boolean, source?: JSXSource, self?: unknown): ReactElement =>
  d(type, localize(type, props), key, isStatic, source, self);
