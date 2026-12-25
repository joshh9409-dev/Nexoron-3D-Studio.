/* Mesh-surface proximity analysis. Uses world-space triangle geometry, not object bounds. */
(function (root) {
  'use strict';
  const CAD = root.CAD || (root.CAD = {});
  function analyze(meshA, meshB, THREE, tolerance, options) {
    options = options || {};
    const tol = Math.max(0, Number.isFinite(+tolerance) ? +tolerance : 2);
    const maxTriangles = Math.max(32, Math.min(3000, options.maxTriangles || 1200));
    if (!meshA || !meshA.geometry || !meshB || !meshB.geometry) throw new Error('Both meshes need buffer geometry');
    meshA.updateWorldMatrix(true, false); meshB.updateWorldMatrix(true, false);
    const build = mesh => {
      const g = mesh.geometry, attr = g.getAttribute('position');
      if (!attr) return [];
      const index = g.index, count = index ? index.count : attr.count;
      const triCount = Math.floor(count / 3), stride = Math.max(1, Math.ceil(triCount / maxTriangles));
      const out = [], v = new THREE.Vector3();
      for (let t = 0; t < triCount; t += stride) {
        const ids = [0,1,2].map(k => index ? index.getX(t * 3 + k) : t * 3 + k);
        const p = ids.map(i => v.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld).clone());
        const tri = new THREE.Triangle(p[0], p[1], p[2]);
        const min = new THREE.Vector3(Math.min(p[0].x,p[1].x,p[2].x),Math.min(p[0].y,p[1].y,p[2].y),Math.min(p[0].z,p[1].z,p[2].z));
        const max = new THREE.Vector3(Math.max(p[0].x,p[1].x,p[2].x),Math.max(p[0].y,p[1].y,p[2].y),Math.max(p[0].z,p[1].z,p[2].z));
        out.push({ tri, p, min, max, centre: p[0].clone().add(p[1]).add(p[2]).multiplyScalar(1/3) });
      }
      return out;
    };
    const A = build(meshA), B = build(meshB);
    if (!A.length || !B.length) return { classification:'unavailable', minDistance:Infinity, samples:0, trianglesA:A.length, trianglesB:B.length };
    const limit2 = tol * tol, scratch = new THREE.Vector3();
    const sample = (sources, targets) => {
      let best2 = Infinity, samples = 0, near = 0;
      for (const s of sources) {
        const points = [s.p[0],s.p[1],s.p[2],s.centre];
        for (const point of points) {
          let local = Infinity;
          for (const t of targets) {
            const dx = Math.max(t.min.x-point.x,0,point.x-t.max.x), dy = Math.max(t.min.y-point.y,0,point.y-t.max.y), dz = Math.max(t.min.z-point.z,0,point.z-t.max.z);
            if (dx*dx+dy*dy+dz*dz > Math.min(local,best2,limit2)) continue;
            t.tri.closestPointToPoint(point, scratch);
            const d2 = point.distanceToSquared(scratch);
            if (d2 < local) local = d2;
          }
          if (local < best2) best2 = local;
          if (local <= limit2) near++;
          samples++;
        }
      }
      return { best2, samples, near };
    };
    const ab = sample(A,B), ba = sample(B,A), min2 = Math.min(ab.best2,ba.best2);
    const distance = Math.sqrt(min2);
    return {
      classification: distance <= tol ? (distance <= 1e-5 ? 'surface-touch-or-intersection' : 'surface-clearance') : 'separate',
      minDistance: distance, samples: ab.samples + ba.samples,
      nearSamples: ab.near + ba.near, trianglesA:A.length, trianglesB:B.length,
      tolerance:tol, approximate: Math.ceil(meshA.geometry.getAttribute('position').count/3) > A.length || Math.ceil(meshB.geometry.getAttribute('position').count/3) > B.length
    };
  }
  CAD.meshContact = { analyze };
})(typeof globalThis !== 'undefined' ? globalThis : window);
