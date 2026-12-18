/** A repo markdown file (SOURCES, PROVENANCE) as formatted text. Raw HTML is dropped; headings start at h3 so the
 * page outline holds; a wide table scrolls inside its own box. */

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import css from './Markdown.module.css';

export function Markdown({ text }: { text: string }) {
  return (
    <div className={css.md}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          h1: 'h3',
          h2: 'h4',
          h3: 'h5',
          h4: 'h6',
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className={css.table} tabIndex={0}>
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
