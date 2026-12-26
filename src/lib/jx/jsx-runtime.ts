import { Fragment, jsx as j, jsxs as js } from 'react/jsx-runtime';
import { localize } from './localize';
import type { ElementType, Key, ReactElement } from 'react';

export { Fragment };
export type { JSX } from 'react/jsx-runtime';
export const jsx = (type: ElementType, props: Record<string, unknown>, key?: Key): ReactElement => j(type, localize(type, props), key);
export const jsxs = (type: ElementType, props: Record<string, unknown>, key?: Key): ReactElement => js(type, localize(type, props), key);
