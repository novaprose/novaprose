import '../src/register';
import {
  CORE_ATOMS,
  CORE_MARKS,
  CORE_SCHEMA_PLUGINS,
  securityProperties,
} from '../../core/test/suites/security';

/**
 * HTML security and stability with the NovaProse Pro plugins that have schema nodes and marks
 * (comments, suggestions, merge tags): the core's property-based suite, their marks and atoms added.
 */
securityProperties({
  plugins: [...CORE_SCHEMA_PLUGINS, 'comments', 'mergetags', 'suggestions'],
  marks: [...CORE_MARKS, 'comment', 'suggestion_insert', 'suggestion_delete', 'suggestion_format'],
  atoms: [...CORE_ATOMS, 'mergetag'],
});
