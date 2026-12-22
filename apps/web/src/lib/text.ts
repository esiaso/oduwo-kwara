import translations from '../locales/sw.json';

type Values = Record<string, string | number>;

/** 'en' until a Kiswahili translation is ready. */
const language: 'en' | 'sw' = 'en';

/**
 * Every word on the screens passes through here. The English text is its own
 * key: `npm run text:extract` gathers it all into src/locales/en.json, and
 * translations go in src/locales/sw.json.
 */
export function t(english: string, values: Values = {}): string {
  const text = (language as string) === 'sw' ? ((translations as Record<string, string>)[english] ?? english) : english;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}
