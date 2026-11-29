import { CORE_JSON_PLUGINS, CORE_NODES, jsonRobustness } from './suites/json-robustness';

/**
 * JSON with attributes of the wrong type never crashes the core (suites/json-robustness.ts): every
 * core node and mark. NovaProse Pro runs the same suite with its nodes and marks added.
 */
jsonRobustness({ plugins: CORE_JSON_PLUGINS, nodes: CORE_NODES });
