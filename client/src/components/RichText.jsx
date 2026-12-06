/**
 * Shows a chatbot answer with the little Markdown Gemini uses: paragraphs, "* " / "- " bullet lists,
 * "1. " numbered lists, "## " headings, **bold**, *italic*, and source citations like [1] or [1, 2].
 * Everything becomes React elements (never raw HTML), so an answer can't inject markup into the page.
 */
const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|\[\d+(?:\s*,\s*\d+)*\])/g;

function inline(text) {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('[') && /^\[[\d,\s]+\]$/.test(part)) {
      const numbers = part.slice(1, -1).split(',').map((n) => n.trim());
      return <span key={i} className="cite" title={`Source ${numbers.join(', ')}`}>[{numbers.join(', ')}]</span>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

/** Group lines into paragraphs, lists and headings. */
function blocksOf(text) {
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', lines: paragraph });
    paragraph = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[*-]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (bullet || numbered) {
      flush();
      const type = bullet ? 'ul' : 'ol';
      const last = blocks.at(-1);
      if (last?.type === type) last.items.push((bullet ?? numbered)[1]);
      else blocks.push({ type, items: [(bullet ?? numbered)[1]] });
    } else if (heading) {
      flush();
      blocks.push({ type: 'h', text: heading[1] });
    } else if (!line.trim()) {
      flush();
    } else {
      paragraph.push(line.trim());
    }
  }
  flush();
  return blocks;
}

export default function RichText({ text }) {
  return (
    <div className="rich">
      {blocksOf(text).map((block, i) => {
        if (block.type === 'ul') return <ul key={i}>{block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ul>;
        if (block.type === 'ol') return <ol key={i}>{block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ol>;
        if (block.type === 'h') return <p key={i}><strong>{inline(block.text)}</strong></p>;
        return (
          <p key={i}>
            {block.lines.map((line, j) => <span key={j}>{j > 0 && <br />}{inline(line)}</span>)}
          </p>
        );
      })}
    </div>
  );
}
