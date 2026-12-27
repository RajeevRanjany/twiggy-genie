const PROVIDER_MARKUP = /<[｜|]{1,2}[^>]*>/g;

export function stripProviderMarkup(text: string): string {
  if (!PROVIDER_MARKUP.test(text)) return text;
  PROVIDER_MARKUP.lastIndex = 0;
  const firstMarkup = text.search(PROVIDER_MARKUP);
  return (firstMarkup === -1 ? text : text.slice(0, firstMarkup)).trim();
}
