/** Makes an SVG from Claude safe to serve: no scripts, event handlers, foreign objects or external links. */
export function sanitizeSvg(svg: string): string | null {
  const s = svg.trim().replace(/^<\?xml[^>]*>\s*/i, '');
  if (!/^<svg[\s>]/i.test(s) || s.length > 50_000) return null;
  return s
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script[^>]*\/?>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/javascript:/gi, '');
}
