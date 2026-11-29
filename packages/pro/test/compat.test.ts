import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/register';
import { createTinymce } from '../../tinymce-compat/src';

/**
 * TinyMCE's premium plugins through the compatibility layer (tinymce.init()), with the NovaProse Pro
 * plugins they map to: template, tinymcespellchecker, a11ychecker, ai, inlinecss, linkchecker.
 */

let tinymce = createTinymce();
afterEach(() => {
  tinymce.remove();
  tinymce = createTinymce();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function page(html: string) {
  document.body.innerHTML = html;
}

describe('tinymce.init with NovaProse Pro', () => {
  it('template: templates with a callback, template_replace_values, mceInsertTemplate, mceTemplate', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    page('<textarea id="t"><p>end</p></textarea>');
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'template',
      toolbar: 'template',
      templates: (done: (list: unknown[]) => void) =>
        done([{ title: 'Greeting', content: '<p>Hi {$name}</p>' }]),
      template_replace_values: { name: 'Ann' },
    });
    const { core } = editor!;
    core.view.dispatch(core.view.state.tr.setSelection(TextSelection.atStart(core.view.state.doc)));
    expect(editor!.execCommand('mceInsertTemplate', false, '<p>Hi {$name}</p>')).toBe(true);
    expect(editor!.getContent()).toBe('<p>Hi Ann</p><p>end</p>');
    expect(editor!.queryCommandSupported('mceTemplate')).toBe(true);
    const dialog = vi.spyOn(core.ui, 'dialog').mockResolvedValue(null);
    expect(editor!.execCommand('mceTemplate')).toBe(true);
    await vi.waitFor(() => expect(dialog).toHaveBeenCalled());
    expect(warn.mock.calls.map((c) => c[0]).join('\n')).not.toMatch(/template/);
  });

  it('tinymcespellchecker: its options and commands, checking through your own service', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    page('<textarea id="t"><p>teh Nova teh</p></textarea>');
    const check = vi.fn(async ({ text }: { text: string }) =>
      [...text.matchAll(/\b(teh|Nova)\b/g)].map((m) => ({
        offset: m.index!,
        length: m[0].length,
        replacements: ['the'],
      })),
    );
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'tinymcespellchecker',
      toolbar: 'spellchecker spellcheckdialog',
      spellchecker_language: 'en_US',
      spellchecker_languages: 'US English=en_US,German=de',
      spellchecker_ignore_list: { en_US: ['Nova'] },
      spellchecker_check: check,
    });
    const { core } = editor!;
    const marks = () => core.view.dom.querySelectorAll('.nova-spell').length;
    await vi.waitFor(() => expect(marks()).toBe(2), { timeout: 3000 });
    expect(check.mock.calls[0]![0]).toMatchObject({ language: 'en-US' });
    const menu = core.ui.registry.get('spellchecker') as unknown as {
      items: (e: unknown) => { label?: string }[];
    };
    expect(menu.items(core).map((item) => item.label)).toContain('German');
    expect(editor!.queryCommandSupported('mceSpellcheckDisable')).toBe(true);
    expect(editor!.execCommand('mceSpellcheckDisable')).toBe(true);
    expect(marks()).toBe(0);
    expect(editor!.execCommand('mceSpellcheckEnable')).toBe(true);
    await vi.waitFor(() => expect(marks()).toBe(2));
    expect(editor!.execCommand('mceSpellcheckDialog')).toBe(true);
    expect(document.querySelector('.nova-spell-bubble')).not.toBeNull();
    expect(editor!.execCommand('mceSpellcheckDialogClose')).toBe(true);
    expect(document.querySelector('.nova-spell-bubble')).toBeNull();
    expect(warn.mock.calls.map((c) => c[0]).join('\n')).not.toMatch(/spellchecker/);
  });

  it('a11ychecker: the a11ycheck button and the a11ychecker_* options', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    page(
      '<textarea id="t"><h2>A</h2><h4>B</h4><p><img src="https://example.com/x.png" alt=""></p></textarea>',
    );
    const filtered: string[] = [];
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'a11ychecker',
      toolbar: 'a11ycheck',
      a11ychecker_level: 'AA',
      a11ychecker_ignored_rules: 'D1, N1',
      a11ychecker_filter_issue: (issue: { id: string; contentID: string }) => {
        filtered.push(`${issue.id}:${issue.contentID}`);
        return true;
      },
    });
    const { core } = editor!;
    expect(core.ui.registry.has('a11ycheck')).toBe(true);
    await core.ui.sidebar.show('a11ychecker');
    const panel = await vi.waitFor(() => {
      const el = core.root.querySelector<HTMLElement>('.nova-a11y-panel');
      if (!el) throw new Error('no panel');
      return el;
    });
    // As in TinyMCE, alt="" is flagged (I1) unless decorative images are allowed.
    expect(filtered).toEqual(['D2:B', 'I1:x.png']);
    expect(panel.querySelectorAll('.nova-a11y-card')).toHaveLength(2);
    expect(warn.mock.calls.map((c) => c[0]).join('\n')).not.toMatch(/a11ychecker/);
  });

  it('ai: ai_request with respondWith.string, the AI events, mceAiDialog; edits as suggestions', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    page('<textarea id="t"><p>The quick brown fox</p></textarea>');
    const seen: Array<Record<string, unknown>> = [];
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'ai',
      toolbar: 'aidialog aishortcuts',
      ai_request: (
        request: Record<string, unknown>,
        respondWith: { string: (cb: (signal: AbortSignal) => Promise<string>) => void },
      ) => {
        seen.push(request);
        respondWith.string(async (signal) => {
          expect(signal).toBeInstanceOf(AbortSignal);
          return 'The quick red fox';
        });
      },
    });
    const { core } = editor!;
    const events: string[] = [];
    editor!.on('AIRequest AIResponse AIError AIDialogOpen AIDialogClose', (event) => {
      events.push(String(event.type));
    });
    // The suggestions plugin comes along: the assistant's edits are suggestions.
    expect(core.hasPlugin('suggestions')).toBe(true);
    expect(editor!.queryCommandSupported('mceAiDialog')).toBe(true);
    core.view.dispatch(
      core.view.state.tr.setSelection(TextSelection.create(core.view.state.doc, 1, 20)),
    );
    editor!.execCommand('mceAiDialog', false, { prompt: 'Change the color', generate: true });
    await vi.waitFor(() => expect(events).toContain('aidialogclose'));
    expect(events).toEqual(['aidialogopen', 'airequest', 'airesponse', 'aidialogclose']);
    expect(seen[0]).toMatchObject({
      query: 'Change the color',
      context: 'The quick brown fox',
      thread: [],
    });
    expect(String(seen[0]!.prompt)).toContain('Instruction: Change the color');
    expect((seen[0]!.system as string[]).length).toBeGreaterThan(2);
    expect(editor!.getContent()).toContain('<del');
    expect(editor!.getContent()).toContain('>red</ins>');
    expect(warn.mock.calls.map((c) => c[0]).join('\n')).not.toMatch(/ai_request|ai_shortcuts/);
  });

  it('ai: respondWith.stream pieces, an HTML answer becomes text, a failure fires AIError', async () => {
    page('<textarea id="t"><p>Start.</p></textarea>');
    let mode: 'stream' | 'html' | 'fail' = 'stream';
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'ai',
      ai_shortcuts: [
        { title: 'Continue', prompt: 'Continue the text' },
        {
          title: 'Tone',
          subprompts: [{ title: 'Formal', prompt: 'Make it formal', selection: true }],
        },
      ],
      ai_request: (
        _request: unknown,
        respondWith: {
          stream: (
            cb: (signal: AbortSignal, message: (text: string) => void) => Promise<void>,
          ) => void;
        },
      ) =>
        respondWith.stream(async (_signal, message) => {
          if (mode === 'fail') throw new Error('Quota exceeded');
          if (mode === 'html') {
            message('<p>One more ');
            message('line.</p>');
            return;
          }
          message(' Next');
          message(' words.');
        }),
    });
    const { core } = editor!;
    const errors: unknown[] = [];
    editor!.on('AIError', (event) => errors.push(event.error));
    core.view.dispatch(core.view.state.tr.setSelection(TextSelection.atEnd(core.view.state.doc)));
    const menu = core.ui.registry.get('aishortcuts');
    if (menu?.type !== 'menu') throw new Error('no aishortcuts');
    const labels = menu
      .items(core)
      .map((e) => (e.type === 'heading' ? `# ${e.label}` : 'label' in e ? e.label : '-'));
    expect(labels).toEqual(['Continue', '-', '# Tone', 'Formal']);
    const run = async () => {
      const item = menu.items(core)[0]!;
      if (item.type === 'separator' || item.type === 'heading') throw new Error();
      item.onSelect();
      await vi.waitFor(() => expect(core.root.querySelector('.nova-dialog')).toBeNull());
    };
    await run();
    expect(editor!.getContent({ format: 'text' })).toBe('Start. Next words.');
    mode = 'html';
    core.setContent('<p>Start.</p>');
    core.view.dispatch(core.view.state.tr.setSelection(TextSelection.atEnd(core.view.state.doc)));
    await run();
    expect(editor!.getContent({ format: 'text' })).toBe('Start. One more line.');
    mode = 'fail';
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const item = menu.items(core)[0]!;
    if (item.type === 'separator' || item.type === 'heading') throw new Error();
    item.onSelect();
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(String(errors[0])).toContain('Quota exceeded');
    await vi.waitFor(() =>
      expect(core.root.querySelector('.nova-dialog-error')?.textContent).toBe(
        'The AI request failed.',
      ),
    );
    expect(error).toHaveBeenCalled();
    editor!.execCommand('mceAiDialogClose');
    expect(core.root.querySelector('.nova-dialog')).toBeNull();
  });

  it('inlinecss: getContent() gives the content with its styles inline; the filters and InlineCSS work', async () => {
    page('<textarea id="t"><p class="lead">Hello <a href="/x">link</a></p></textarea>');
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'inlinecss lists nosuchemailplugin',
      valid_classes: 'lead',
      content_style: '.lead { color: #7c3aed } a { color: red } .skip { color: blue }',
      inlinecss_selector_filter: (selector: string) => selector !== '.skip',
    });
    const events: string[] = [];
    editor!.on('InlineCSS', (event) => events.push(String(event.type)));
    const inlinecss = editor!.plugins.inlinecss as { getContent(): Promise<{ html: string }> };
    const { html } = await inlinecss.getContent();
    expect(events).toEqual(['inlinecss']);
    expect(html).toContain('<p class="lead" style="margin: 0 0 12px; color: #7c3aed">');
    expect(html).toMatch(
      /<a href="http[^"]*\/x" style="text-decoration: underline; color: red">link<\/a>/,
    );
    // editor.plugins: what is listed and works; not what is missing.
    expect(Object.keys(editor!.plugins).sort()).toEqual(['inlinecss', 'lists']);
  });

  it('linkchecker: the service address and preprocess, without a warning', async () => {
    page('<textarea id="t"><p><a href="https://example.com/gone?k=1">x</a></p></textarea>');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ results: { 'https://example.com/gone': 'invalid' } })),
      );
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'linkchecker',
      linkchecker_service_url: '/check-links',
      linkchecker_preprocess: (data: { url: string }) => ({ url: data.url.split('?')[0] }),
      linkchecker_content_css: '/linkchecker.css',
    });
    await vi.waitFor(() =>
      expect(editor!.core.view.dom.querySelector('.nova-link-broken')).not.toBeNull(),
    );
    expect(fetch.mock.calls[0]![0]).toBe('/check-links');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({
      urls: ['https://example.com/gone'],
    });
    expect(warn.mock.calls.flat().join(' ')).not.toContain('linkchecker');
  });

  it('ai_shortcuts: false hides the shortcuts', async () => {
    page('<textarea id="t"></textarea>');
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'ai',
      ai_shortcuts: false,
      ai_request: () => undefined,
    });
    expect(editor!.core.ui.registry.has('aishortcuts')).toBe(false);
    expect(editor!.core.ui.registry.has('aidialog')).toBe(true);
  });

  it('suggestededits and a NovaProse key in license_key: suggestions on, the key passed on', async () => {
    page('<textarea id="t"><p>Hi</p></textarea>');
    const [editor] = await tinymce.init({
      selector: '#t',
      plugins: 'suggestededits',
      license_key: 'NP1.abc.def',
    });
    expect(editor!.core.hasPlugin('suggestions')).toBe(true);
    expect(editor!.core.options.licenseKey).toBe('NP1.abc.def');
  });
});
