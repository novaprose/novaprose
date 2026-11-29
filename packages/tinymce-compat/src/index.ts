import { createEditor, loadLanguage, registerHtmlRules, type TextPattern } from '@novaprose/core';
import { htmlRules } from '@novaprose/core/html-rules';
import { servicesOf } from '@novaprose/core/plugin-kit';
import type { AiRequest, TinyAiHandler } from './ai';
import { CompatEditor, iconPackFor } from './editor';
import { activePlugins, mapOptions, type TinyConfig } from './options';

/**
 * A compatibility layer with the `tinymce` API, to move to NovaProse without rewriting the integration:
 *
 * ```js
 * import { tinymce } from '@novaprose/tinymce-compat';
 * tinymce.init({ selector: 'textarea', plugins: 'lists link image', toolbar: 'undo redo | bold italic' });
 * ```
 *
 * Or with a <script> tag (the CDN build sets window.tinymce and adds the styles itself).
 * The behavior follows TinyMCE's public documentation; no TinyMCE code is used.
 */

type PluginFn = (editor: CompatEditor, url: string) => unknown;

export interface TinyMCECompat {
  /** The API version this compatibility targets (some integrations check it). */
  readonly majorVersion: string;
  readonly minorVersion: string;
  /** A flag: this is NovaProse. */
  readonly novaprose: true;
  readonly activeEditor: CompatEditor | null;
  readonly editors: CompatEditor[];
  init(config: TinyConfig): Promise<CompatEditor[]>;
  get(): CompatEditor[];
  get(id: string | number): CompatEditor | null;
  remove(selector?: string | CompatEditor): void;
  triggerSave(): void;
  execCommand(command: string, ui?: boolean, value?: unknown): boolean;
  readonly PluginManager: {
    add(name: string, plugin: PluginFn): void;
    get(name: string): PluginFn | undefined;
    requireLangPack(): void;
    urls: Record<string, string>;
  };
  readonly IconManager: { add(name: string, pack: { icons: Record<string, string> }): void };
  readonly util: { I18n: { translate(text: string): string } };
}

const warned = new Set<string>();
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[nova] tinymce-compat: ${message}`);
}

/**
 * An icon pack's script (icons_url): a classic script from an http(s) address, as TinyMCE loads it.
 * Resolves when it has run, failed or taken too long: the editors then draw the built-in icons.
 */
function loadIconPack(url: string): Promise<void> {
  let href: URL;
  try {
    href = new URL(url, document.baseURI);
  } catch {
    warnOnce(`icons_url is not an address: ${url}`);
    return Promise.resolve();
  }
  if (href.protocol !== 'https:' && href.protocol !== 'http:') {
    warnOnce('icons_url must be an http or https address');
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const script = document.createElement('script');
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      warnOnce(`icon pack took too long to load: ${href.href}`);
      done();
    }, 10_000);
    script.src = href.href;
    script.addEventListener('load', done);
    script.addEventListener('error', () => {
      warnOnce(`icon pack failed to load: ${href.href}`);
      done();
    });
    document.head.append(script);
  });
}

/** The number for ids of editors without their own id (mce_1, mce_2…). */
let counter = 0;

const px = (value: unknown) => (typeof value === 'number' ? `${value}px` : String(value));

export function createTinymce(): TinyMCECompat {
  // valid_elements with attributes, extended_valid_elements and custom_elements are common TinyMCE options.
  registerHtmlRules(htmlRules);
  const all: CompatEditor[] = [];
  const plugins = new Map<string, PluginFn>();
  /** Icon packs by name (tinymce.IconManager.add): the icons option picks one. */
  const iconPacks = new Map<string, Record<string, string>>();
  let active: CompatEditor | null = null;

  async function initOne(target: HTMLElement, config: TinyConfig): Promise<CompatEditor> {
    const existing = all.find((e) => e.targetElm === target && !e.removed);
    if (existing) return existing;

    const { options, unknown, missingPlugins, proPlugins } = mapOptions(config);
    // icons: 'name' draws the editor with that pack, the built-in buttons included; what it lacks stays.
    const pack = typeof config.icons === 'string' ? iconPacks.get(config.icons) : undefined;
    if (pack) options.icons = iconPackFor(pack);
    else if (typeof config.icons === 'string' && config.icons !== 'default')
      warnOnce(`icon pack "${config.icons}" is not loaded (tinymce.IconManager.add or icons_url)`);
    if (unknown.length) warnOnce(`options not supported yet: ${unknown.join(', ')}`);
    const custom = String(
      Array.isArray(config.plugins) ? config.plugins.join(' ') : (config.plugins ?? ''),
    )
      .split(/[\s,]+/)
      .filter((name) => plugins.has(name));
    const missing = missingPlugins.filter((name) => !plugins.has(name));
    if (missing.length) warnOnce(`plugins not available: ${missing.join(', ')}`);
    const pro = proPlugins.filter((name) => !plugins.has(name));
    if (pro.length)
      warnOnce(
        `plugins of NovaProse Pro: ${pro.join(', ')} — import '@novaprose/pro' before tinymce.init() (or add its script to the page)`,
      );

    const id = target.id || `mce_${++counter}`;
    if (!target.id) target.id = id;
    const isTextarea = target instanceof HTMLTextAreaElement;
    const initial = isTextarea ? target.value : target.innerHTML;
    const settings: Record<string, unknown> = { ...config, __initialContent: initial };

    let host: HTMLElement;
    if (config.inline === true && !isTextarea) {
      target.replaceChildren();
      host = target;
    } else {
      host = document.createElement('div');
      host.className = 'nova-compat';
      target.after(host);
      target.hidden = true;
      settings.__wrapper = host;
    }

    let compat!: CompatEditor;
    // text_patterns: TinyMCE's patterns, their formats and commands through this editor's formatter
    // and execCommand (so its own formats and commands work as well).
    const tinyPattern = (raw: unknown): unknown => {
      const p = raw as {
        start?: unknown;
        end?: unknown;
        format?: unknown;
        cmd?: unknown;
        value?: unknown;
        replacement?: unknown;
        trigger?: unknown;
      } | null;
      if (!p || typeof p.start !== 'string') return null;
      if (typeof p.replacement === 'string') return { start: p.start, replacement: p.replacement };
      const formats = (Array.isArray(p.format) ? p.format : [p.format]).filter(
        (f): f is string => typeof f === 'string',
      );
      const cmd = typeof p.cmd === 'string' ? p.cmd : null;
      if (!cmd && !formats.length) return null;
      return {
        start: p.start,
        ...(typeof p.end === 'string' && p.end ? { end: p.end } : {}),
        ...(p.trigger === 'enter' ? { trigger: 'enter' } : {}),
        value: p.value,
        command: (_editor: unknown, value: unknown) => {
          if (cmd) compat.execCommand(cmd, false, value);
          else for (const format of formats) compat.formatter.apply(format);
        },
      };
    };
    if (Array.isArray(config.text_patterns)) {
      // Malformed entries come back as null: the core leaves them out.
      options.textPatterns = config.text_patterns.map(tinyPattern) as TextPattern[];
    }
    const lookup = config.text_patterns_lookup;
    if (typeof lookup === 'function') {
      options.textPatternsLookup = (context) => {
        const extra = (lookup as (ctx: unknown) => unknown)(context);
        return (Array.isArray(extra) ? extra.map(tinyPattern) : []) as TextPattern[];
      };
      if (!options.textPatterns) options.textPatterns = [];
    }
    // The save plugin: the callbacks get the TinyMCE-style editor; before saving, the content goes
    // into the <textarea>, as in TinyMCE.
    const onSave = config.save_onsavecallback;
    const onCancel = config.save_oncancelcallback;
    const save = {
      ...(config.save_enablewhendirty !== undefined
        ? { enableWhenDirty: config.save_enablewhendirty !== false }
        : {}),
      ...(typeof onSave === 'function'
        ? {
            onSave: () => {
              compat.save();
              return (onSave as (editor: CompatEditor) => void | Promise<void>)(compat);
            },
          }
        : {}),
      ...(typeof onCancel === 'function'
        ? { onCancel: () => (onCancel as (editor: CompatEditor) => void)(compat) }
        : {}),
    };
    // ai_request: TinyMCE's request and respondWith; AIRequest, AIResponse and AIError go to this
    // editor. The adapter loads with the first request (a separate chunk: the main file stays smaller).
    const aiRequest = config.ai_request;
    const ai =
      typeof aiRequest === 'function'
        ? {
            ...(options.pluginOptions?.ai as Record<string, unknown> | undefined),
            async *request(request: AiRequest) {
              const { tinyAiRequest } = await import('./ai');
              yield* tinyAiRequest(aiRequest as TinyAiHandler, (name, event) =>
                compat?.fire(name, event),
              )(request);
            },
          }
        : null;
    const pluginOptions = {
      ...options.pluginOptions,
      ...(Object.keys(save).length ? { save } : {}),
      ...(ai ? { ai } : {}),
    };
    const core = createEditor({
      ...options,
      ...(Object.keys(pluginOptions).length ? { pluginOptions } : {}),
      element: host,
      content: initial,
      setup: (editor) => {
        compat = new CompatEditor(editor, target, id, settings);
        // Plugins added through tinymce.PluginManager.add, as in TinyMCE: (editor, url).
        for (const name of custom) {
          try {
            // What the plugin returns is its API, at editor.plugins.<name> (as in TinyMCE).
            const api = plugins.get(name)!(compat, '');
            compat.plugins[name] =
              api && typeof api === 'object' ? (api as Record<string, unknown>) : {};
          } catch (error) {
            console.error(`[nova] tinymce-compat: plugin "${name}" failed`, error);
          }
        }
        (config.setup as ((e: CompatEditor) => void) | undefined)?.(compat);
      },
    });

    if (config.height !== undefined) core.root.style.height = px(config.height);
    if (config.min_height !== undefined) core.root.style.minHeight = px(config.min_height);
    if (config.max_height !== undefined) core.root.style.maxHeight = px(config.max_height);
    if (config.width !== undefined) core.root.style.width = px(config.width);

    // Events: changes, selection, focus and keyboard, with names from the TinyMCE API.
    let changedSinceFocus = false;
    core.on('change', () => {
      compat.setDirty(true);
      changedSinceFocus = true;
      compat.fire('input');
    });
    core.on('selectionChange', () => {
      compat.fire('NodeChange', { element: compat.selection.getNode(), selectionChange: true });
    });
    core.on('focus', () => {
      active = compat;
      changedSinceFocus = false;
      compat.fire('focus');
    });
    core.on('blur', () => {
      if (changedSinceFocus) compat.fire('change', { level: { content: compat.getContent() } });
      changedSinceFocus = false;
      compat.fire('blur');
    });
    for (const name of [
      'keydown',
      'keyup',
      'keypress',
      'click',
      'dblclick',
      'mousedown',
      'mouseup',
      'paste',
      'copy',
      'cut',
      'drop',
    ]) {
      core.view.dom.addEventListener(name, (event) => compat.fireNative(name, event));
    }
    // The AI assistant's window opening and closing (the ai plugin signals them on its root).
    core.root.addEventListener('nova-ai-dialogopen', () => compat.fire('AIDialogOpen'));
    core.root.addEventListener('nova-ai-dialogclose', () => compat.fire('AIDialogClose'));
    // Autocorrect and capitalization switched on or off from the menu.
    core.root.addEventListener('nova-autocorrect-toggle', (event) => {
      const { feature, on } = (event as CustomEvent<{ feature: string; on: boolean }>).detail;
      compat.fire(
        (feature === 'capitalize' ? 'Capitalize' : 'Autocorrect') + (on ? 'Start' : 'End'),
      );
    });
    // Submitting the form puts the content into the <textarea>, as TinyMCE does.
    const form = isTextarea ? target.form : target.closest('form');
    form?.addEventListener('submit', () => compat.save());
    compat.on('remove', () => {
      const index = all.indexOf(compat);
      if (index >= 0) all.splice(index, 1);
      if (active === compat) active = all[0] ?? null;
    });

    all.push(compat);
    active ??= compat;
    await core.ready;
    if (compat.removed) return compat;
    // editor.plugins: the listed plugins that work, so `if (editor.plugins.x)` checks are right.
    for (const name of activePlugins(config, (plugin) => core.hasPlugin(plugin)))
      compat.plugins[name] ??= {};
    if (compat.plugins.inlinecss) {
      // inlinecss: the content with its styles inline (for email), loaded when first asked for.
      compat.plugins.inlinecss.getContent = async () => {
        compat.fire('InlineCSS');
        // The email plugin of NovaProse Pro offers the content with its styles inline.
        const { emailHTML } = servicesOf(core);
        return { html: emailHTML ? await emailHTML({ document: false }) : core.getHTML() };
      };
    }
    compat.initialized = true;
    compat.fire('init');
    (config.init_instance_callback as ((e: CompatEditor) => void) | undefined)?.(compat);
    // A view or a sidebar open from the start (registered by then, in setup or by plugins); a view wins.
    if (typeof config.view_show === 'string' && config.view_show)
      core.ui.view.show(config.view_show);
    else if (typeof config.sidebar_show === 'string' && config.sidebar_show)
      void core.ui.sidebar.show(config.sidebar_show);
    return compat;
  }

  const api: TinyMCECompat = {
    majorVersion: '7',
    minorVersion: '0.0',
    novaprose: true,
    get activeEditor() {
      return active;
    },
    get editors() {
      return [...all];
    },
    async init(config) {
      // init is often called in <head>: the elements don't exist yet, so wait for the document to parse, as TinyMCE does.
      if (document.readyState === 'loading') {
        await new Promise((resolve) =>
          document.addEventListener('DOMContentLoaded', resolve, { once: true }),
        );
      }
      // A language with a loader (every pack in the CDN build) loads before the editors are created, like langs/<code>.js
      // in TinyMCE: interface strings are read at creation. If it fails to load, English is used and the editor works.
      // icons_url: the pack's script calls tinymce.IconManager.add; it runs before the editors are created.
      if (
        typeof config.icons === 'string' &&
        typeof config.icons_url === 'string' &&
        !iconPacks.has(config.icons)
      ) {
        await loadIconPack(config.icons_url);
      }
      if (typeof config.language === 'string') {
        await loadLanguage(config.language.replace('_', '-')).catch((error: unknown) => {
          console.warn('[nova] tinymce-compat: language pack failed to load', error);
          return false;
        });
      }
      const targets: HTMLElement[] = config.target
        ? [config.target]
        : config.selector
          ? [...document.querySelectorAll<HTMLElement>(config.selector)]
          : [];
      if (!targets.length) warnOnce(`no elements match "${config.selector ?? ''}"`);
      const editors: CompatEditor[] = [];
      for (const target of targets) editors.push(await initOne(target, config));
      return editors;
    },
    get: ((id?: string | number) => {
      if (id === undefined) return [...all];
      if (typeof id === 'number') return all[id] ?? null;
      return all.find((e) => e.id === id) ?? null;
    }) as TinyMCECompat['get'],
    remove(selector) {
      const targets =
        selector === undefined
          ? [...all]
          : typeof selector === 'string'
            ? all.filter(
                (e) => e.id === selector.replace(/^#/, '') || e.targetElm.matches(selector),
              )
            : [selector];
      targets.forEach((editor) => editor.remove());
    },
    triggerSave() {
      all.forEach((editor) => editor.save());
    },
    execCommand(command, ui, value) {
      return active?.execCommand(command, ui, value) ?? false;
    },
    PluginManager: {
      add: (name, plugin) => {
        plugins.set(name, plugin);
      },
      get: (name) => plugins.get(name),
      requireLangPack: () => {},
      urls: {},
    },
    IconManager: {
      add: (name, pack) => {
        const icons = pack && typeof pack.icons === 'object' && pack.icons ? pack.icons : {};
        const own = Object.fromEntries(
          Object.entries(icons).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        );
        iconPacks.set(String(name), { ...iconPacks.get(String(name)), ...own });
        // Buttons of your own with icon: '<name>' find the pack's icons, as before.
        for (const [icon, svg] of Object.entries(own)) CompatEditor.registerIcon(icon, svg);
      },
    },
    util: { I18n: { translate: (text) => text } },
  };
  return api;
}

/** The shared `tinymce` object for modules (the CDN build puts it into window.tinymce). */
export const tinymce = createTinymce();

export { CompatEditor };
export { mapOptions, type TinyConfig } from './options';
