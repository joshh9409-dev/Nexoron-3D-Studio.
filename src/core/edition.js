/* Nexoron edition capabilities.
 * Prototype-only selection: browser configuration is not purchase enforcement.
 * Production licensing must use signed server-issued entitlements.
 */
(function (root) {
  'use strict';
  const CAD = root.CAD = root.CAD || {};
  const FEATURES = Object.freeze({
    coreEditor: true,
    starterParts: true,
    fullPartsLibrary: false,
    photoPartGeneration: false,
    advancedPartCreation: false,
    advancedAssemblyTools: false,
    advancedExport: false,
    templatesAndBatch: false
  });
  const PRO = Object.freeze(Object.keys(FEATURES).reduce((out, key) => { out[key] = true; return out; }, {}));
  const BASIC_STARTER_PARTS = Object.freeze(['bar-magnet', 'disc-magnet', 'hex-bolt', 'washer']);
  const requested = String(root.NEXORON_EDITION || 'development').toLowerCase();
  const edition = requested === 'basic' || requested === 'pro' ? requested : 'development';
  const capabilities = edition === 'basic' ? FEATURES : PRO;
  const api = Object.freeze({
    edition,
    isDevelopment: edition === 'development',
    has(feature) { return !!capabilities[feature]; },
    canUsePart(id) { return edition !== 'basic' || BASIC_STARTER_PARTS.includes(String(id)); },
    visibleParts(parts) { return (parts || []).filter(part => this.canUsePart(part.id)); },
    snapshot() { return { edition, capabilities: Object.assign({}, capabilities) }; }
  });
  CAD.editions = api;
})(typeof window !== 'undefined' ? window : globalThis);
