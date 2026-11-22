const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'span',
  'div',
  'a',
]);

const ALLOWED_STYLES = new Set([
  'color',
  'background-color',
  'text-align',
  'font-weight',
  'font-style',
  'text-decoration',
  'font-size',
]);

export function sanitizeSafeHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  // Strip dangerous script/style/iframe/object/svg/form tags completely first
  let cleaned = rawHtml
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|meta|link)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|meta|link)[^>]*\/?>/gi, '');

  // Strip event handlers (onClick, onError, etc.) and javascript:/data: urls
  cleaned = cleaned.replace(/<([a-zA-Z0-9]+)([^>]*)>/g, (_match, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }

    const safeAttrs: string[] = [];

    if (tag === 'a') {
      const hrefMatch = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
      if (/^https?:\/\//i.test(href)) {
        const escapedHref = href.replace(/"/g, '&quot;');
        safeAttrs.push(`href="${escapedHref}" target="_blank" rel="noopener noreferrer"`);
      }
    }

    const styleMatch = rawAttrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawStyle = styleMatch?.[1] || styleMatch?.[2] || '';
    if (rawStyle) {
      const filteredDecls = rawStyle
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .filter((decl) => {
          const [prop, ...rest] = decl.split(':');
          if (!prop || rest.length === 0) return false;
          const p = prop.trim().toLowerCase();
          const v = rest.join(':').trim().toLowerCase();
          if (!ALLOWED_STYLES.has(p)) return false;
          if (/expression|url\s*\(|javascript:|vbscript:/i.test(v)) return false;
          return true;
        });
      if (filteredDecls.length > 0) {
        safeAttrs.push(`style="${filteredDecls.join('; ').replace(/"/g, '&quot;')}"`);
      }
    }

    const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
    return `<${tag}${attrStr}>`;
  });

  // Remove orphaned closing tags of disallowed elements
  cleaned = cleaned.replace(/<\/([a-zA-Z0-9]+)\s*>/g, (_m, rawTag: string) => {
    const tag = rawTag.toLowerCase();
    return ALLOWED_TAGS.has(tag) ? `</${tag}>` : '';
  });

  return cleaned.trim();
}

export function stripHtmlToPlainText(html: string): string {
  return (html || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-4]|blockquote)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
