/* Per-instance transform overrides. Keeps shared part definitions and geometry immutable. */
(function (root) {
  'use strict';
  const CAD = root.CAD = root.CAD || {};
  const api = CAD.instanceTransforms = {};

  api.keyFor = function (inst) {
    if (!inst || !inst.def) throw new Error('instance needs a part definition id');
    if (!Number.isInteger(inst.qtyIdx) || inst.qtyIdx < 1) throw new Error('instance needs a stable quantity index');
    return String(inst.def) + '#' + String(inst.qtyIdx);
  };

  api.normalize = function (value) {
    const source = value && typeof value === 'object' ? value : {};
    const clean = {};
    Object.keys(source).forEach(key => {
      if (!key || key.length > 160) return;
      const item = source[key];
      if (!item || typeof item !== 'object') return;
      const translation = vector(item.translation);
      const rotation = vector(item.rotation);
      clean[key] = { translation, rotation };
    });
    return clean;
  };

  function vector(value) {
    if (!Array.isArray(value) || value.length !== 3) return [0, 0, 0];
    return value.map(n => Number.isFinite(Number(n)) ? Number(n) : 0);
  }

  api.set = function (map, key, field, values) {
    if (field !== 'translation' && field !== 'rotation') throw new Error('unsupported transform field');
    if (!Array.isArray(values) || values.length !== 3 || !values.every(Number.isFinite)) throw new Error('transform must contain three finite numbers');
    const next = api.normalize(map);
    next[key] = next[key] || { translation: [0, 0, 0], rotation: [0, 0, 0] };
    next[key][field] = values.slice();
    return next;
  };

  /* World-space translation, then local XYZ rotation, applied after authored placement. */
  api.compose = function (baseMatrix, override, THREE) {
    if (!THREE || !THREE.Matrix4 || !THREE.Euler) throw new Error('Three.js Matrix4 and Euler are required');
    const item = api.normalize({ selected: override || {} }).selected;
    const t = item.translation, r = item.rotation;
    const translation = new THREE.Matrix4().makeTranslation(t[0], t[1], t[2]);
    const rotation = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(
      r[0] * Math.PI / 180, r[1] * Math.PI / 180, r[2] * Math.PI / 180, 'XYZ'
    ));
    return translation.multiply(baseMatrix.clone()).multiply(rotation);
  };
})(typeof window !== 'undefined' ? window : globalThis);
