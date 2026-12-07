/**
 * Commands that only affect presentation (style size, limit placement,
 * delimiter sizing). Dropping them loses nothing an output converter can
 * represent, so converters remove them without reporting degradation.
 */
const BIG_SIZES = ['big', 'Big', 'bigg', 'Bigg'];

export const PRESENTATIONAL_NOOPS: ReadonlySet<string> = new Set([
    'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle',
    'limits', 'nolimits',
    ...BIG_SIZES.flatMap(size => [size, `${size}l`, `${size}r`, `${size}m`]),
]);
