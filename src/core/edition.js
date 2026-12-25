/* Nexoron edition capabilities.
 * Demo gating is a client-side prototype only. Production activation must use
 * signed server-issued per-device entitlements and a verified checkout.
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
    templatesAndBatch: false,
    dimensionGenerator: false
  });
  const PRO = Object.freeze(Object.keys(FEATURES).reduce((out, key) => { out[key] = true; return out; }, {}));
  const DEMO = Object.freeze(Object.assign({}, PRO, {
    dimensionGenerator: false,
    advancedExport: false,
    partsInsert: false,
    multiPhotoUpload: false,
    multiProject: false
  }));
  const BASIC_STARTER_PARTS = Object.freeze(['bar-magnet', 'disc-magnet', 'hex-bolt', 'washer']);
  let configured = root.NEXORON_EDITION || 'development';
  try { if (root.location && root.location.search) configured = new URLSearchParams(root.location.search).get('edition') || configured; } catch (_) { /* non-browser test/runtime */ }
  const requested = String(configured).toLowerCase();
  const edition = requested === 'demo' || requested === 'basic' || requested === 'pro' ? requested : 'development';
  const capabilities = edition === 'demo' ? DEMO : edition === 'basic' ? FEATURES : PRO;
  const api = Object.freeze({
    edition,
    isDemo: edition === 'demo',
    isDevelopment: edition === 'development',
    has(feature) { return !!capabilities[feature]; },
    canUsePart(id) { return edition === 'demo' ? false : edition !== 'basic' || BASIC_STARTER_PARTS.includes(String(id)); },
    canExport() { return edition !== 'demo' && !!capabilities.advancedExport; },
    maxProjects() { return edition === 'demo' ? 1 : Infinity; },
    maxPhotoUploads() { return edition === 'demo' ? 1 : Infinity; },
    visibleParts(parts) { return edition === 'demo' ? (parts || []).slice() : (parts || []).filter(part => this.canUsePart(part.id)); },
    snapshot() { return { edition, capabilities: Object.assign({}, capabilities), maxProjects: this.maxProjects(), maxPhotoUploads: this.maxPhotoUploads() }; }
  });
  CAD.editions = api;
})(typeof window !== 'undefined' ? window : globalThis);
