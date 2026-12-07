import type { RendererAdapter } from './types';
import { katexAdapter } from './adapters/katex';

/** Every renderer adapter, highest priority first. */
export const ADAPTERS: RendererAdapter[] = [katexAdapter].sort((a, b) => b.priority - a.priority);

/** One selector matching anything any adapter can discover. */
export function combinedSelector(adapters: readonly RendererAdapter[] = ADAPTERS): string {
    return adapters.map(a => a.selector).join(', ');
}
