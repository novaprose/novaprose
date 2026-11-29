import { CORE_ATOMS, CORE_MARKS, CORE_SCHEMA_PLUGINS, securityProperties } from './suites/security';

/**
 * HTML security and stability of the core, property-based (suites/security.ts): random HTML and
 * JSON with dangerous constructs, every core plugin with schema nodes. NovaProse Pro runs the same
 * suite with its plugins added (packages/pro/test/security.property.test.ts).
 */
securityProperties({ plugins: CORE_SCHEMA_PLUGINS, marks: CORE_MARKS, atoms: CORE_ATOMS });
