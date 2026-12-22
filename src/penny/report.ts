/** Penny fork: the small part of Markdown that research reports use, as data. Text only, never HTML. */
export type Block =
  | { kind: 'h'; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] };

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isRule = (line: string) => /^\s*\|?\s*:?-{2,}[-\s|:]*$/.test(line);

export function toBlocks(md: string): Block[] {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push({ kind: 'p', text: para.join(' ') }); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const head = /^\s*#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim() || /^\s*([-*_])\1{2,}\s*$/.test(line)) { flush(); continue; }
    if (head) { flush(); out.push({ kind: 'h', text: head[1].replace(/\*\*/g, '').trim() }); continue; }
    if (line.includes('|') && isRule(lines[i + 1] || '')) {
      flush();
      const t: Block = { kind: 'table', head: cells(line), rows: [] };
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) t.rows.push(cells(lines[i]));
      i--;
      out.push(t);
      continue;
    }
    if (bullet || num) {
      flush();
      const kind = bullet ? 'ul' : 'ol';
      const last = out[out.length - 1];
      const text = (bullet || num)![1];
      if (last && last.kind === kind) last.items.push(text); else out.push({ kind, items: [text] });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return out;
}

/** Bold, page numbers like [2] or [1, 3], and plain text. */
export function toSpans(text: string): { t: string; k?: 'b' | 'ref' }[] {
  // A source number stays with the word before it.
  return text.replace(/\s+(\[\d+(?:\s*,\s*\d+)*\])/g, '$1').split(/(\*\*[^*]+\*\*|\[\d+(?:\s*,\s*\d+)*\])/).filter(Boolean).map((t) => (
    /^\*\*.+\*\*$/.test(t) ? { t: t.slice(2, -2), k: 'b' as const }
      : /^\[[\d,\s]+\]$/.test(t) ? { t: t.slice(1, -1), k: 'ref' as const } : { t }
  ));
}

export const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** "Today", "Yesterday", a weekday within the week, else a date. */
export function dayName(iso: string, now: Date): string {
  const d = new Date(iso);
  if (isNaN(+d)) return '';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const n = Math.round((+start(now) - +start(d)) / 86400000);
  if (n <= 0) return 'Today';
  if (n === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', n < 7 ? { weekday: 'long' } : { month: 'long', day: 'numeric' });
}
