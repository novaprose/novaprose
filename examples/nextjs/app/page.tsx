import { renderHTML } from '@novaprose/core';
import { Editor } from './editor';

/** A saved document (JSON from editor.getJSON()), as it would come from your database. */
const saved = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Hello from ' },
        { type: 'text', text: 'Next.js', marks: [{ type: 'bold' }] },
        { type: 'text', text: '. Edit this text.' },
      ],
    },
  ],
};

/**
 * A server component: it renders the saved document to HTML without an editor (fast, indexable),
 * and the editor itself starts in the browser.
 */
export default function Page() {
  const html = renderHTML(saved);
  return (
    <main>
      <h1>NovaProse + Next.js</h1>
      <h2>Rendered on the server</h2>
      {/* renderHTML writes only the document's own elements, with every address checked. */}
      <div className="preview" dangerouslySetInnerHTML={{ __html: html }} />
      <h2>Editor</h2>
      <Editor initial={html} />
    </main>
  );
}
