/* Triangle-triangle closest distance, including edge crossings that vertex sampling misses. */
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
        const min = new THREE.Vector3(Math.min(p[0].x,p[1].x,p[2].x),Math.min(p[0].y,p[1].y,p[2].y),Math.min(p[0].z,p[1].z,p[2].z));
        const max = new THREE.Vector3(Math.max(p[0].x,p[1].x,p[2].x),Math.max(p[0].y,p[1].y,p[2].y),Math.max(p[0].z,p[1].z,p[2].z));
        out.push({ tri:new THREE.Triangle(p[0],p[1],p[2]), p, min, max });
      }
      return out;
    };
    const A=build(meshA), B=build(meshB);
    if (!A.length || !B.length) return { classification:'unavailable', minDistance:Infinity, samples:0, trianglesA:A.length, trianglesB:B.length };
    function buildBVH(items, leafSize) {
      const bounds = list => {
        const min = new THREE.Vector3(Infinity,Infinity,Infinity), max = new THREE.Vector3(-Infinity,-Infinity,-Infinity);
        list.forEach(t => { min.min(t.min); max.max(t.max); }); return { min, max };
      };
      function make(list) {
        const box = bounds(list);
        if (list.length <= leafSize) return { min:box.min, max:box.max, items:list };
        const span = box.max.clone().sub(box.min);
        const axis = span.x >= span.y && span.x >= span.z ? 'x' : (span.y >= span.z ? 'y' : 'z');
        list.sort((a,b) => (a.min[axis]+a.max[axis]) - (b.min[axis]+b.max[axis]));
        const mid = Math.floor(list.length/2);
        return { min:box.min, max:box.max, left:make(list.slice(0,mid)), right:make(list.slice(mid)) };
      }
      return make(items.slice());
    }
    function boxDistance2(a,b) {
      const dx=Math.max(b.min.x-a.max.x,a.min.x-b.max.x,0), dy=Math.max(b.min.y-a.max.y,a.min.y-b.max.y,0), dz=Math.max(b.min.z-a.max.z,a.min.z-b.max.z,0);
      return dx*dx+dy*dy+dz*dz;
    }
    const v = () => new THREE.Vector3();
    function segmentDistance2(p1,q1,p2,q2) {
      const d1=q1.clone().sub(p1), d2=q2.clone().sub(p2), r=p1.clone().sub(p2);
      const a=d1.dot(d1), e=d2.dot(d2), f=d2.dot(r); let x=0,y=0;
      if (a<=1e-20 && e<=1e-20) return p1.distanceToSquared(p2);
      if (a<=1e-20) y=Math.max(0,Math.min(1,f/e));
      else {
        const c=d1.dot(r);
        if (e<=1e-20) x=Math.max(0,Math.min(1,-c/a));
        else {
          const b=d1.dot(d2), den=a*e-b*b;
          if (den!==0) x=Math.max(0,Math.min(1,(b*f-c*e)/den));
          y=(b*x+f)/e;
          if (y<0) { y=0; x=Math.max(0,Math.min(1,-c/a)); }
          else if (y>1) { y=1; x=Math.max(0,Math.min(1,(b-c)/a)); }
        }
      }
      return p1.clone().addScaledVector(d1,x).distanceToSquared(p2.clone().addScaledVector(d2,y));
    }
    function segmentHitsTriangle(p0,p1,tri) {
      const dir=p1.clone().sub(p0), e1=tri.b.clone().sub(tri.a), e2=tri.c.clone().sub(tri.a);
      const h=v().crossVectors(dir,e2), det=e1.dot(h);
      if (Math.abs(det)<1e-10) return false;
      const inv=1/det, sv=p0.clone().sub(tri.a), u=inv*sv.dot(h);
      if (u<0 || u>1) return false;
      const q=v().crossVectors(sv,e1), w=inv*dir.dot(q);
      if (w<0 || u+w>1) return false;
      const t=inv*e2.dot(q);
      return t>=-1e-9 && t<=1+1e-9;
    }
    function triDistance2(a,b) {
      const dx=Math.max(b.min.x-a.max.x,a.min.x-b.max.x,0), dy=Math.max(b.min.y-a.max.y,a.min.y-b.max.y,0), dz=Math.max(b.min.z-a.max.z,a.min.z-b.max.z,0);
      if (dx*dx+dy*dy+dz*dz > best2) return Infinity;
      let d2=Infinity, q=v();
      for (let i=0;i<3;i++) {
        if (segmentHitsTriangle(a.p[i],a.p[(i+1)%3],b.tri) ||
            segmentHitsTriangle(b.p[i],b.p[(i+1)%3],a.tri)) return 0;
      }
      for (const p of a.p) { b.tri.closestPointToPoint(p,q); d2=Math.min(d2,p.distanceToSquared(q)); }
      for (const p of b.p) { a.tri.closestPointToPoint(p,q); d2=Math.min(d2,p.distanceToSquared(q)); }
      for (let i=0;i<3;i++) for (let j=0;j<3;j++)
        d2=Math.min(d2,segmentDistance2(a.p[i],a.p[(i+1)%3],b.p[j],b.p[(j+1)%3]));
      return d2;
    }
    let best2=Infinity, pairs=0, within=0, nodePairs=0;
    const tol2=tol*tol, treeA=buildBVH(A,8), treeB=buildBVH(B,8), stack=[[treeA,treeB]];
    while (stack.length) {
      const pair=stack.pop(), na=pair[0], nb=pair[1]; nodePairs++;
      if (boxDistance2(na,nb) > Math.min(best2,tol2)) continue;
      if (na.items && nb.items) {
        for (const a of na.items) for (const b of nb.items) {
          if (boxDistance2(a,b) > Math.min(best2,tol2)) continue;
          const d2=triDistance2(a,b); pairs++;
          if (d2<best2) best2=d2;
          if (d2<=tol2) within++;
          if (best2<=1e-20) break;
        }
      } else if (na.items) { stack.push([na,nb.left],[na,nb.right]); }
      else if (nb.items) { stack.push([na.left,nb],[na.right,nb]); }
      else { stack.push([na.left,nb.left],[na.left,nb.right],[na.right,nb.left],[na.right,nb.right]); }
      if (best2<=1e-20) break;
    }
    const distance=Math.sqrt(best2);
    return {
      classification: distance<=1e-5 ? 'surface-touch-or-intersection' : (distance<=tol ? 'surface-clearance':'separate'),
      minDistance:distance, samples:pairs, nearSamples:within, nodePairs,
      trianglesA:A.length, trianglesB:B.length, tolerance:tol,
      approximate:Math.ceil(meshA.geometry.getAttribute('position').count/3)>A.length ||
        Math.ceil(meshB.geometry.getAttribute('position').count/3)>B.length,
      method:'triangle-triangle closest distance'
    };
  }
  CAD.meshContact={analyze};
})(typeof globalThis!=='undefined'?globalThis:window);
