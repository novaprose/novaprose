import { createEditor, registerLanguage, type Editor, type EmbedInfo } from '@novaprose/core';
import { signedUpload } from '@novaprose/core/upload';
import phosphor from '@novaprose/core/icons/phosphor';
import tabler from '@novaprose/core/icons/tabler';
import compact from '@novaprose/core/skins/compact.css?raw';
import rounded from '@novaprose/core/skins/rounded.css?raw';
import square from '@novaprose/core/skins/square.css?raw';
// The paid plugins (comments, suggestions, AI, the checkers…): registered by name, no key on localhost.
import '@novaprose/pro';
import type { AiRequest } from '@novaprose/pro';
import type {
  SpellCheckMatch,
  SpellCheckRequest,
} from '../../../packages/pro/src/plugins/spellchecker';
import '@novaprose/core/style.css';
import './playground.css';
import ru from '@novaprose/core/i18n/ru';

// Language packs aren't built into the core: ?lang=ru checks the Russian translation.
registerLanguage('ru', ru);

/** People for "@" in the playground (?comments=1). */
/** Versions for the history in the playground (?comments=1). */
const REVISIONS: { id: string; createdAt: number; authors: string[]; html: string }[] = [];

const PEOPLE = [
  { id: 'u-boris', name: 'Boris Petrov', description: 'Engineering' },
  { id: 'u-carla', name: 'Carla Mendes', description: 'Design' },
  { id: 'u-dmitry', name: 'Dmitry Orlov', description: 'Head of Sales' },
];

const SAMPLE = `
<h1>Welcome to NovaProse</h1>
<p>This is the <strong>playground</strong> of the editor core on <em>ProseMirror</em>. Try:</p>
<ul>
  <li><p>Markdown shortcuts: <code>#</code> + space, <code>-</code> + space, <code>1.</code> + space, <code>&gt;</code> + space, <code>\`\`\`</code></p></li>
  <li><p>Keyboard shortcuts: Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Z / Ctrl+Y, Tab in a list</p></li>
  <li><p>Pasting from Word or Google Docs: see the HTML it produces on the right</p></li>
</ul>
<blockquote><p>Everything typed here goes through the same schema that produces the HTML on the right.</p></blockquote>
<p style="text-align: center;">Centered text, <span style="color: #1d4ed8;">text color</span>, <span style="background-color: #fef08a;">highlight</span> and <span style="font-family: Georgia, serif;">another font</span>.</p>
<p>Put the cursor into <a href="https://prosemirror.net">this link</a> and a bubble appears. Ctrl+K inserts a link, Alt+F10 moves to the toolbar.</p>
<pre><code class="language-ts">const editor = createEditor({ element, content: '&lt;p&gt;Hello&lt;/p&gt;' });</code></pre>
<p>Keep writing here, below the code block: code is left out of spell checking and AI edits.</p>
`;

// v3: the sample ends with a paragraph (a click at the end used to land in the code block).
const STORAGE_KEY = 'nova-playground-content-v3';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const output = $('#output');
const stats = $('#stats');
let tab: 'html' | 'json' = 'html';

/**
 * An offline demo AI model: predictable edits (e2e checks them), the answer streams word by word.
 * In a real application the request goes to your server, and from there to the model (see the "AI assistant" guide).
 */
async function* demoModel(request: AiRequest): AsyncGenerator<string> {
  const rewrite: Record<string, (text: string) => string> = {
    shorter: (t) => t.replace(/\b(very|really|just|quite|actually)\s+/gi, ''),
    fix: (t) => t.replace(/\bteh\b/g, 'the').replace(/ {2,}/g, ' '),
    improve: (t) => t.replace(/\bgood\b/g, 'excellent'),
    formal: (t) => t.replace(/\bhi\b/gi, 'Hello'),
  };
  const edit = /spelling/i.test(request.instruction)
    ? rewrite.fix!
    : /formal/i.test(request.instruction)
      ? rewrite.formal!
      : rewrite.improve!;
  const result =
    request.action === 'describe'
      ? // Alternative text for an image (e2e/ai.spec.ts): it says whether the image itself came along.
        request.image?.data
        ? 'A small blue square, sent as image data.'
        : 'A small blue square.'
      : request.action === 'continue'
        ? 'This sentence was written by the demo model.'
        : request.action === 'summarize'
          ? 'A short summary from the demo model.'
          : request.action === 'complete'
            ? // Autocomplete: a short continuation of the text at the cursor.
              `${/\s$/.test(request.before) ? '' : ' '}and a little more.`
            : request.action === 'chat'
              ? /title/i.test(request.instruction)
                ? 'A Demo Title'
                : `The document has ${request.document.split(/\s+/).filter(Boolean).length} words.`
              : request.action === 'edit' && /structure/i.test(request.instruction)
                ? // Structure: a title before the first block, the rest as a bulleted list, the last one removed.
                  [
                    '<block after="0" type="h2">A Demo Title</block>\n',
                    ...[
                      ...request.text.matchAll(/<block id="(\d+)"[^>]*>([\s\S]*?)<\/block>/g),
                    ].map(([, id, text], index, all) =>
                      index === all.length - 1 && all.length > 2
                        ? `<block id="${id}" remove></block>\n`
                        : index > 0
                          ? `<block id="${id}" type="bullet">${text}</block>\n`
                          : '',
                    ),
                  ].join('')
                : request.action === 'edit' && /table/i.test(request.instruction)
                  ? // A table: the blocks after the first become its rows (text and word count), and go.
                    (() => {
                      const all = [
                        ...request.text.matchAll(/<block id="(\d+)"[^>]*>([\s\S]*?)<\/block>/g),
                      ].slice(1);
                      const rows = all.map(
                        ([, , text]) =>
                          `<tr><td>${text}</td><td>${text!.split(/\s+/).filter(Boolean).length}</td></tr>`,
                      );
                      return (
                        `<table after="1"><tr><th>Item</th><th>Words</th></tr>${rows.join('')}</table>\n` +
                        all.map(([, id]) => `<block id="${id}" remove></block>\n`).join('')
                      );
                    })()
                  : request.action === 'edit'
                    ? // Edits of the document: only the blocks that change, in the editor's block format.
                      [...request.text.matchAll(/<block id="(\d+)"[^>]*>([\s\S]*?)<\/block>/g)]
                        .filter(([, , text]) => edit(text!) !== text)
                        .map(([, id, text]) => `<block id="${id}">${edit(text!)}</block>\n`)
                        .join('') || 'NO CHANGES'
                    : request.action === 'review'
                      ? // Remarks on the document: two known misspellings with fixes, a vague word without one.
                        [...request.text.matchAll(/<block id="(\d+)"[^>]*>([\s\S]*?)<\/block>/g)]
                          .flatMap(([, id, text]) => [
                            ...[...text!.matchAll(/\b(teh|recieve)\b/g)].map(
                              ([word]) =>
                                `<finding block="${id}"><quote>${word}</quote><fix>${word === 'teh' ? 'the' : 'receive'}</fix><why>A spelling mistake.</why></finding>\n`,
                            ),
                            ...(/\bgood\b/.test(text!)
                              ? [
                                  `<finding block="${id}"><quote>good</quote><fix></fix><why>Say what exactly is good.</why></finding>\n`,
                                ]
                              : []),
                          ])
                          .join('') || 'NO PROBLEMS'
                      : request.action === 'custom' && !request.text
                        ? // A custom request at the cursor gets a long answer (several seconds of streaming): e2e cancels it midway.
                          'Once upon a time, the demo model told a story. '.repeat(40)
                        : (rewrite[request.action] ?? ((t: string) => t))(request.text);
  for (const word of result.split(/(?<= )/)) {
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (request.signal.aborted) return;
    yield word;
  }
}

/**
 * An offline demo spell checker (?spell=1): a few known mistakes, predictable for e2e. In a real
 * application the text goes to your server, and from there to LanguageTool or another service.
 */
const MISSPELLED: Record<string, string[]> = {
  teh: ['the', 'ten'],
  recieve: ['receive'],
  wierd: ['weird', 'wired'],
};
async function demoSpellCheck(request: SpellCheckRequest): Promise<SpellCheckMatch[]> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  const matches: SpellCheckMatch[] = [];
  for (const m of request.text.matchAll(/\b(teh|recieve|wierd)\b/g)) {
    matches.push({
      offset: m.index!,
      length: m[0].length,
      kind: 'spelling',
      message: 'Possible spelling mistake found.',
      replacements: MISSPELLED[m[0]],
    });
  }
  for (const m of request.text.matchAll(/\ba (apple|hour|idea)\b/g)) {
    matches.push({
      offset: m.index!,
      length: m[0].length,
      kind: 'grammar',
      message: 'Use “an” instead of “a” before a vowel sound.',
      replacements: [`an ${m[1]}`],
    });
  }
  return matches;
}

/**
 * An offline demo link checker (?linkcheck=1): an address with "broken" in it doesn't answer. In a
 * real application the addresses go to your server, which asks each site (see the "Link checker" guide).
 */
async function demoLinkCheck(urls: string[]) {
  await new Promise((resolve) => setTimeout(resolve, 30));
  return Object.fromEntries(
    urls.map((url) => [url, url.includes('broken') ? ('invalid' as const) : ('valid' as const)]),
  );
}

/**
 * An offline demo of page cards (?parity=1, mediaembed): a page gets a title from its address, a
 * description and a picture; "photo" in the address is a picture, "nothing" has no card. In a real
 * application your server reads the page's Open Graph tags (see the "Embeds" guide).
 */
async function demoEmbed(url: string): Promise<EmbedInfo | null> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (url.includes('nothing')) return null;
  const image = new URL('/edit-demo.png', location.href).href;
  if (url.includes('photo')) return { type: 'photo', image, title: 'A demo photo' };
  const { hostname, pathname } = new URL(url);
  const words = pathname.split('/').filter(Boolean).pop()?.replace(/[-_]+/g, ' ') ?? '';
  return {
    title: words ? words[0]!.toUpperCase() + words.slice(1) : hostname,
    description: `A page on ${hostname}, described by the playground's demo service.`,
    image,
    site: hostname.replace(/^www\./, ''),
  };
}

// ?icons=tabler|phosphor: an icon pack; ?skin=rounded|square|compact: a skin (e2e/themes.spec.ts).
const iconPack = { tabler, phosphor }[new URLSearchParams(location.search).get('icons') ?? ''];
const skin = { rounded, square, compact }[new URLSearchParams(location.search).get('skin') ?? ''];
if (skin)
  document.head.append(Object.assign(document.createElement('style'), { textContent: skin }));

const stickyOffset = Number(new URLSearchParams(location.search).get('sticky'));
if (stickyOffset > 0) {
  const bar = document.createElement('div');
  bar.className = 'pg-fixed-header';
  bar.style.cssText = `position: fixed; inset: 0 0 auto; height: ${stickyOffset}px; background: #24292f; z-index: 10;`;
  document.body.prepend(bar);
}

const editor = createEditor({
  element: $('#editor'),
  content: localStorage.getItem(STORAGE_KEY) ?? SAMPLE.trim(),
  placeholder: 'Start typing…',
  ...(iconPack ? { icons: iconPack } : {}),
  // ?resize=1 | both: a resize handle in the statusbar; ?disabled=1: a disabled editor.
  ...(new URLSearchParams(location.search).has('resize')
    ? { resize: new URLSearchParams(location.search).get('resize') === 'both' ? 'both' : true }
    : {}),
  disabled: new URLSearchParams(location.search).has('disabled'),
  // ?toolbar=sliding | scrolling | wrap: what the toolbar does when it doesn't fit (floating by default).
  ...(['sliding', 'scrolling', 'wrap'].includes(
    new URLSearchParams(location.search).get('toolbar') ?? '',
  )
    ? {
        toolbarMode: new URLSearchParams(location.search).get('toolbar') as
          'sliding' | 'scrolling' | 'wrap',
      }
    : {}),
  // ?mergetags=1: template variables (e2e/editor-options.spec.ts drives them).
  ...(new URLSearchParams(location.search).has('mergetags')
    ? { toolbar: 'undo redo | mergetags | bold italic' }
    : {}),
  // ?styles=1: the "Styles" menu with custom formats (classes + content styles for them).
  ...(new URLSearchParams(location.search).has('styles')
    ? {
        toolbar: 'undo redo | styles | bold italic | link image',
        styleFormats: [
          {
            title: 'Layout',
            items: [
              { title: 'Lead paragraph', block: 'p', classes: 'lead' },
              { title: 'Note', block: 'p', classes: 'note' },
              { title: 'Pull quote', block: 'blockquote', classes: 'pull' },
            ],
          },
          {
            title: 'Text',
            items: [
              { title: 'Marker', inline: 'span', classes: 'marker' },
              { title: 'Red', inline: 'span', styles: { color: '#d1242f' } },
            ],
          },
          { title: 'Image left', selector: 'img', classes: 'float-left' },
        ],
        contentStyle: [
          '.lead { font-size: 1.2em; color: #57606a; }',
          '.note { padding: 8px 12px; border-left: 3px solid #0969da; background: rgba(9,105,218,.08); }',
          '.pull { font-size: 1.3em; font-style: italic; }',
          '.marker { background: #fff8c5; }',
          '.float-left { float: left; margin: 0 12px 8px 0; }',
        ].join('\n'),
      }
    : {}),
  // ?langs=1: the language button (e2e/wcag.spec.ts marks a passage in another language).
  ...(new URLSearchParams(location.search).has('langs')
    ? { toolbar: 'undo redo | bold italic | language | link' }
    : {}),
  // ?sticky=60: the page has its own fixed header that tall; the editor's header sticks below it.
  ...(stickyOffset > 0 ? { toolbarStickyOffset: stickyOffset } : {}),
  // ?contentcss=1: content styles from a file (+ @import) and as a string (e2e/editor-options.spec.ts drives them).
  ...(new URLSearchParams(location.search).has('contentcss')
    ? { contentCss: '/test-css/content.css', contentStyle: 'h2 { color: rgb(0, 128, 0) }' }
    : {}),
  // ?picker=1: "Browse" in the link/image/video dialogs (imitating your own file manager).
  ...(new URLSearchParams(location.search).has('picker')
    ? {
        filePicker: async ({ type }: { type: string }) =>
          type === 'image'
            ? { url: 'https://picsum.photos/seed/nova/640/360', alt: 'A sample image' }
            : { url: 'https://example.com/report.pdf', text: 'Report.pdf', title: 'PDF, 2 MB' },
      }
    : {}),
  // A built-in plugin: it loads lazily as a separate chunk.
  // ?parity=1: the parity plugins (e2e/plugins-parity.spec.ts drives them).
  plugins: [
    'insertdatetime',
    'quickbars',
    ...(new URLSearchParams(location.search).has('mergetags') ? ['mergetags'] : []),
    // ?drive=1: files (Nova Drive) on the drive server in development mode (e2e/drive.spec.ts).
    ...(new URLSearchParams(location.search).has('drive') ? ['drive'] : []),
    // ?noneditable=1: locked content (e2e/noneditable.spec.ts).
    ...(new URLSearchParams(location.search).has('noneditable') ? ['noneditable'] : []),
    ...(new URLSearchParams(location.search).has('parity')
      ? [
          'charmap',
          'emoticons',
          'nonbreaking',
          'autolink',
          'autosave',
          'visualblocks',
          'anchor',
          'pagebreak',
          'media',
          'pageembed',
          'mediaembed',
          'advtable',
          'advcode',
          'editimage',
          'directionality',
          'advlist',
          'checklist',
          'codesample',
          'draghandle',
          'accordion',
          'tableofcontents',
          'math',
        ]
      : []),
    // ?comments=1: comments on the text (e2e/comments.spec.ts drives them).
    // Together with them, "@" mentions (in the text and in comments), people from PEOPLE below.
    ...(new URLSearchParams(location.search).has('comments')
      ? ['comments', 'mentions', 'revisionhistory', 'suggestions']
      : []),
    // ?tools=1: change case, format painter, permanent pen, invisible characters, save, Markdown,
    // importcss, templates, footnotes (e2e/formatting-tools.spec.ts).
    ...(new URLSearchParams(location.search).has('tools')
      ? [
          'casechange',
          'formatpainter',
          'permanentpen',
          'visualchars',
          'save',
          'markdown',
          'importcss',
          'template',
          'footnotes',
        ]
      : []),
    // ?ai=1: the AI assistant with an offline demo model (e2e/ai.spec.ts); edits arrive as suggestions.
    ...(new URLSearchParams(location.search).has('ai')
      ? [...(new URLSearchParams(location.search).has('comments') ? [] : ['suggestions']), 'ai']
      : []),
    // ?spell=1: the spell checker with an offline demo service (e2e/spellchecker.spec.ts).
    ...(new URLSearchParams(location.search).has('spell') ? ['spellchecker'] : []),
    // ?autocorrect=1: typos corrected as you type (e2e/autocorrect.spec.ts).
    ...(new URLSearchParams(location.search).has('autocorrect') ? ['autocorrect'] : []),
    // ?typography=1: typographic quotes, dashes and symbols on request (e2e/typography.spec.ts).
    ...(new URLSearchParams(location.search).has('typography') ? ['typography'] : []),
    // ?a11y=1: the accessibility checker (e2e/a11ychecker.spec.ts).
    ...(new URLSearchParams(location.search).has('a11y') ? ['a11ychecker'] : []),
    // ?email=1: Email preview, the content as an email (e2e/email.spec.ts).
    ...(new URLSearchParams(location.search).has('email') ? ['email'] : []),
    // ?linkcheck=1: broken links found by an offline demo service (e2e/linkchecker.spec.ts).
    ...(new URLSearchParams(location.search).has('linkcheck') ? ['linkchecker'] : []),
    // ?fullpage=1: a whole HTML page, its head kept, with the menu bar (e2e/fullpage.spec.ts).
    ...(new URLSearchParams(location.search).has('fullpage') ? ['fullpagehtml'] : []),
  ],
  pluginOptions: {
    // The drive server Playwright starts (playwright.config.ts): no token in development mode.
    drive: { url: 'http://localhost:1235' },
    // &complete=1 turns on autocomplete (e2e/ai.spec.ts).
    ai: {
      request: demoModel,
      autocomplete: new URLSearchParams(location.search).has('complete') ? { delay: 300 } : false,
    },
    // The sample text is in English, while the page says lang="ru": the built-in list is English.
    autocorrect: { language: 'en' },
    typography: { language: 'en-US', remember: false },
    spellchecker: {
      check: demoSpellCheck,
      languages: [
        { code: 'en-US', name: 'English (US)' },
        { code: 'en-GB', name: 'English (UK)' },
      ],
      addToDictionary: (word: string) => console.info('[playground] added to dictionary:', word),
    },
    linkchecker: { check: demoLinkCheck, delay: 200 },
    mediaembed: { resolve: demoEmbed },
    // Templates for "Insert template" (e2e/formatting-tools.spec.ts).
    template: {
      templates: [
        {
          title: 'Meeting notes',
          description: 'Date, attendees and decisions',
          content:
            '<h2>Meeting notes</h2><p>Date: <span class="cdate">-</span></p><ul><li><p>Decision</p></li></ul>',
        },
        {
          title: 'Letter',
          description: 'A short letter with a greeting',
          content: '<p>Dear {$name},</p><p>Best regards</p>',
        },
      ],
      values: { name: 'Ann' },
    },
    // Saving in the playground keeps the HTML on the page (e2e/formatting-tools.spec.ts reads it).
    save: {
      onSave: (e: Editor) => {
        (window as unknown as { lastSaved?: string }).lastSaved = e.getHTML();
      },
    },
    mergetags: {
      list: [
        {
          title: 'Client',
          items: [
            { key: 'client', label: 'Client name' },
            { key: 'phone', label: 'Phone' },
          ],
        },
        { title: 'Order', items: [{ key: 'orderId', label: 'Order number' }] },
      ],
    },
    comments: { author: { id: 'anna', name: 'Anna' } },
    suggestions: { author: { id: 'anna', name: 'Anna' } },
    // Version history without a server: versions in the page's memory ("Save version" takes an HTML snapshot).
    revisionhistory: {
      list: async () => REVISIONS.map(({ html: _html, ...revision }) => revision),
      load: async (revision: { id: string }) => REVISIONS.find((r) => r.id === revision.id)!.html,
      save: async () => {
        REVISIONS.push({
          id: String(REVISIONS.length + 1),
          createdAt: Date.now(),
          authors: ['Anna'],
          html: editor.getHTML(),
        });
      },
    },
    // Imitates searching for people on a server (with a delay, like a real request).
    mentions: {
      fetch: (query: string) =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve(
                PEOPLE.filter((p) =>
                  p.name
                    .toLowerCase()
                    .split(' ')
                    .some((w) => w.startsWith(query.toLowerCase())),
                ),
              ),
            50,
          ),
        ),
    },
  },
  // Modes and the menubar: ?mode=inline | distraction-free, ?menubar=1
  mode: (new URLSearchParams(location.search).get('mode') ?? 'classic') as
    'classic' | 'inline' | 'distraction-free',
  menubar:
    new URLSearchParams(location.search).has('menubar') ||
    new URLSearchParams(location.search).has('fullpage'),
  // Content restrictions for manual checks: ?invalid=h1,table&styles=color
  ...(new URLSearchParams(location.search).has('invalid')
    ? { invalidElements: new URLSearchParams(location.search).get('invalid')! }
    : {}),
  ...(new URLSearchParams(location.search).has('styles')
    ? { validStyles: new URLSearchParams(location.search).get('styles')! }
    : {}),
  language: new URLSearchParams(location.search).get('lang') ?? 'en',
  // ?dir=rtl: interface and text right to left (for ?lang=he|ar it turns on by itself).
  ...(new URLSearchParams(location.search).get('dir') === 'rtl'
    ? { direction: 'rtl' as const }
    : {}),
  // ?upload=s3: an upload adapter to "storage" a pretend server signs for (e2e/upload.spec.ts
  // answers the PUT); ?upload=slow adds a delay, ?upload=fail an error.
  ...(new URLSearchParams(location.search).get('upload') === 's3'
    ? {
        uploadImage: signedUpload(async (file) => ({
          url: `https://storage.example.test/images/${encodeURIComponent(file.name)}?X-Amz-Signature=demo`,
        })),
      }
    : new URLSearchParams(location.search).get('upload') === 'inspect'
      ? {
          // ?upload=inspect: the files the editor uploads are kept in window.uploads
          // (e2e/image-optimize.spec.ts); &original turns the preparation off.
          uploadImage: (file: File) => {
            ((window as unknown as { uploads?: File[] }).uploads ??= []).push(file);
            return new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.readAsDataURL(file);
            });
          },
          ...(new URLSearchParams(location.search).has('original') ? { imageOptimize: false } : {}),
        }
      : new URLSearchParams(location.search).has('upload')
        ? {
            uploadImage: (file: File, progress: (p: number) => void) =>
              new Promise<string>((resolve, reject) => {
                const mode = new URLSearchParams(location.search).get('upload');
                let p = 0;
                const timer = setInterval(() => progress((p = Math.min(100, p + 20))), 300);
                setTimeout(() => {
                  clearInterval(timer);
                  if (mode === 'fail') reject(new Error('The server is unavailable'));
                  else {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.readAsDataURL(file);
                  }
                }, 1600);
              }),
          }
        : {}),
  onChange: (e) => {
    localStorage.setItem(STORAGE_KEY, e.getHTML());
    render(e);
  },
});

function render(e: Editor) {
  output.textContent =
    tab === 'html' ? formatHTML(e.getHTML()) : JSON.stringify(e.getJSON(), null, 2);
  const text = e.getText().trim();
  const words = text ? text.split(/\s+/).length : 0;
  stats.textContent = `Words: ${words} · Characters: ${text.length}`;
}

function formatHTML(html: string): string {
  return html.replace(/(<\/(p|h\d|li|ul|ol|blockquote|pre)>|<hr>)/g, '$1\n').trim();
}

$<HTMLInputElement>('#readonly').addEventListener('change', (ev) => {
  editor.setEditable(!(ev.target as HTMLInputElement).checked);
});

$<HTMLSelectElement>('#theme').addEventListener('change', (ev) => {
  const value = (ev.target as HTMLSelectElement).value;
  if (value === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = value;
});

$('#reset').addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  editor.setContent(SAMPLE.trim());
});

document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    tab = button.dataset.tab as 'html' | 'json';
    document
      .querySelectorAll('[data-tab]')
      .forEach((b) => b.setAttribute('aria-selected', String(b === button)));
    render(editor);
  });
});

render(editor);

// ?parity=1: a view in place of the editor, a short report on the text (e2e/plugins-parity.spec.ts).
if (new URLSearchParams(location.search).has('parity')) {
  editor.ui.registry.addView('report', {
    title: 'Report',
    buttons: [
      { text: 'Back to the text', buttonType: 'primary', onAction: (e) => e.ui.view.hide() },
    ],
    onShow: (api) => {
      const words = editor.getText().split(/\s+/).filter(Boolean).length;
      const headings = [...editor.view.dom.querySelectorAll('h1, h2, h3')];
      const count = document.createElement('p');
      count.textContent = `${words} words, ${headings.length} headings`;
      const list = document.createElement('ul');
      for (const heading of headings) {
        const item = document.createElement('li');
        item.textContent = heading.textContent ?? '';
        list.append(item);
      }
      api.getContainer().replaceChildren(count, list);
    },
  });
}

// For debugging from the browser console: window.editor
(window as unknown as { editor: Editor }).editor = editor;
