import type { RendererAdapter } from './types';
import { katexAdapter } from './adapters/katex';
import { mathmlAdapter } from './adapters/mathml';
import { mathjax2Adapter } from './adapters/mathjax2';
import { wikipediaAdapter } from './adapters/wikipedia';
import { googleXpmAdapter } from './adapters/googleXpm';
import { mathjaxAdapter } from './adapters/mathjax';
import { latexImageAdapter } from './adapters/latexImage';

/** Every renderer adapter, highest priority first. */
export const ADAPTERS: RendererAdapter[] = [wikipediaAdapter, googleXpmAdapter, katexAdapter, mathmlAdapter, mathjax2Adapter, mathjaxAdapter, latexImageAdapter].sort((a, b) => b.priority - a.priority);

/** One selector matching anything any adapter can discover. */
export function combinedSelector(adapters: readonly RendererAdapter[] = ADAPTERS): string {
    return adapters.map(a => a.selector).join(', ');
}
