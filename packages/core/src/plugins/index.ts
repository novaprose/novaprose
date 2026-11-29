import { registerPlugin } from '../plugins';
import accordion from './accordion';
import anchor from './anchor';
import math from './math';
import tableofcontents from './tableofcontents';
import mentions from './mentions';
import media from './media';
import pageembed from './pageembed';
import advtable from './advtable';
import mediaembed from './mediaembed';
import fullpagehtml from './fullpagehtml';
import pagebreak from './pagebreak';
import footnotes from './footnotes';
import noneditable from './noneditable';
import uniqueid from './uniqueid';

/**
 * The catalog of built-in NovaProse plugins. Each one is attached by name (`plugins: ['insertdatetime']`)
 * and loads lazily, as a separate chunk, without growing the core. The plugins of NovaProse Pro
 * (comments, suggestions, revisionhistory…) register themselves from `@novaprose/pro`.
 */
registerPlugin('insertdatetime', () => import('./insertdatetime'));
registerPlugin('casechange', () => import('./casechange'));
registerPlugin('formatpainter', () => import('./formatpainter'));
registerPlugin('permanentpen', () => import('./permanentpen'));
registerPlugin('visualchars', () => import('./visualchars'));
registerPlugin('save', () => import('./save'));
registerPlugin('markdown', () => import('./markdown'));
registerPlugin('importcss', () => import('./importcss'));
registerPlugin('autocorrect', () => import('./autocorrect'));
registerPlugin('typography', () => import('./typography'));
registerPlugin('advcode', () => import('./advcode'));
registerPlugin('editimage', () => import('./editimage'));
registerPlugin('quickbars', () => import('./quickbars'));
registerPlugin('charmap', () => import('./charmap'));
registerPlugin('emoticons', () => import('./emoticons'));
registerPlugin('nonbreaking', () => import('./nonbreaking'));
registerPlugin('checklist', () => import('./checklist'));
registerPlugin('codesample', () => import('./codesample'));
registerPlugin('draghandle', () => import('./draghandle'));
registerPlugin('autolink', () => import('./autolink'));
registerPlugin('autosave', () => import('./autosave'));
registerPlugin('autoresize', () => import('./autoresize'));
registerPlugin('visualblocks', () => import('./visualblocks'));

// Plugins with document nodes: the schema is needed when the editor is created, so they aren't lazy.
registerPlugin('anchor', anchor);
// Nodes right away, the interface and commands in the lazy part (NovaPlugin.load).
registerPlugin('accordion', accordion);
registerPlugin('tableofcontents', tableofcontents);
registerPlugin('math', math);
registerPlugin('pagebreak', pagebreak);
registerPlugin('footnotes', footnotes);
registerPlugin('noneditable', noneditable);
registerPlugin('uniqueid', uniqueid);
registerPlugin('media', media);
registerPlugin('pageembed', pageembed);
registerPlugin('advtable', advtable);
registerPlugin('mediaembed', mediaembed);
registerPlugin('fullpagehtml', fullpagehtml);
registerPlugin('mentions', mentions);
registerPlugin('directionality', () => import('./directionality'));
registerPlugin('advlist', () => import('./advlist'));
