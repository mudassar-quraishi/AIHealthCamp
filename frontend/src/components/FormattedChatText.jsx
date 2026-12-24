import React from 'react';

const INLINE_TOKEN_RE = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`|(?:^|[\s(])_[^_\n]+?_(?=$|[\s.,;:)!?]))/g;

function renderInlineMarkdown(text) {
  if (!text) return null;
  const nodes = [];
  let lastIndex = 0;
  let match;
  let keyIdx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`c-${keyIdx++}`} className="px-1 py-0.5 rounded bg-black/5 dark:bg-white/10 font-mono text-[11px]">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i-${keyIdx++}`} className="italic opacity-85">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      const prefix = token[0] === '_' ? '' : token[0];
      const inner = token[0] === '_' ? token.slice(1, -1) : token.slice(2, -1);
      if (prefix) nodes.push(prefix);
      nodes.push(
        <em key={`u-${keyIdx++}`} className="italic opacity-90">
          {inner}
        </em>
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : text;
}

/**
 * Cleanly formats assistant & chatbot markdown-lite text (bold labels, italic categories,
 * aligned bullet/numbered lists, headings, and muted disclaimer footnotes) without HTML injection.
 */
export default function FormattedChatText({ text, className = '' }) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;

  const lines = raw.split(/\r?\n/);
  const blocks = [];
  let listType = null;
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ kind: listType, items: listItems });
      listType = null;
      listItems = [];
    }
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      return;
    }

    const bulletMatch = line.match(/^(?:[•\-*])\s+(.+)$/);
    if (bulletMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(bulletMatch[1]);
      return;
    }

    const numMatch = line.match(/^(\d+)[.)]\s+(.+)$/);
    if (numMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push({ num: numMatch[1], content: numMatch[2] });
      return;
    }

    flushList();

    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push({ kind: 'heading', content: headingMatch[1] });
      return;
    }

    const isFootnote =
      /^[_*](?:Note|नोट|ध्यान दें):/i.test(line) ||
      (/^[_*]/.test(line) && /\((?:Source|स्रोत):/i.test(line));
    if (isFootnote) {
      blocks.push({ kind: 'note', content: line });
      return;
    }

    blocks.push({ kind: 'p', content: line });
  });

  flushList();

  return (
    <div className={`space-y-1.5 leading-relaxed ${className}`}>
      {blocks.map((blk, idx) => {
        if (blk.kind === 'heading') {
          return (
            <div key={idx} className="font-bold tracking-tight">
              {renderInlineMarkdown(blk.content)}
            </div>
          );
        }
        if (blk.kind === 'ul') {
          return (
            <ul key={idx} className="space-y-1.5 my-1">
              {blk.items.map((item, j) => (
                <li key={j} className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 mt-[6px] shrink-0" />
                  <span className="flex-1">{renderInlineMarkdown(item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (blk.kind === 'ol') {
          return (
            <ol key={idx} className="space-y-1.5 my-1">
              {blk.items.map((item, j) => (
                <li key={j} className="flex items-start gap-1.5">
                  <span className="font-semibold opacity-75 shrink-0">{item.num}.</span>
                  <span className="flex-1">{renderInlineMarkdown(item.content)}</span>
                </li>
              ))}
            </ol>
          );
        }
        if (blk.kind === 'note') {
          return (
            <div
              key={idx}
              className="pt-1.5 mt-1.5 border-t border-current/15 text-[11px] opacity-80 leading-relaxed"
            >
              {renderInlineMarkdown(blk.content)}
            </div>
          );
        }
        return (
          <p key={idx} className="leading-relaxed">
            {renderInlineMarkdown(blk.content)}
          </p>
        );
      })}
    </div>
  );
}
