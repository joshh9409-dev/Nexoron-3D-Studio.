/* Instance-aware assembly anchor constraints. Applies positional corrections only. */
(function(root){
  'use strict'; const CAD=root.CAD||(root.CAD={});
  const TYPES=['fixed','hinge','slider','clearance'];
  const V=(THREE,a)=>new THREE.Vector3(a[0],a[1],a[2]);
  const arr=v=>[v.x,v.y,v.z];
  function normalize(rows){
    return (Array.isArray(rows)?rows:[]).filter(c=>c&&c.aKey&&c.bKey&&c.aKey!==c.bKey&&TYPES.includes(c.type)).map(c=>({
      id:String(c.id||''),a:String(c.a||''),b:String(c.b||''),aKey:String(c.aKey),bKey:String(c.bKey),type:c.type,
      anchorA:Array.isArray(c.anchorA)?c.anchorA.slice(0,3).map(Number):[0,0,0],anchorB:Array.isArray(c.anchorB)?c.anchorB.slice(0,3).map(Number):[0,0,0],
      axisA:Array.isArray(c.axisA)?c.axisA.slice(0,3).map(Number):[1,0,0],axisB:Array.isArray(c.axisB)?c.axisB.slice(0,3).map(Number):[1,0,0],
      offset:Number.isFinite(+c.offset)?+c.offset:0,label:String(c.label||''),status:'reviewed'
    })).filter(c=>[...c.anchorA,...c.anchorB,...c.axisA,...c.axisB].every(Number.isFinite));
  }
  function upsert(rows,item){const list=normalize(rows),i=list.findIndex(c=>c.aKey===item.aKey&&c.bKey===item.bKey||c.aKey===item.bKey&&c.bKey===item.aKey);if(i>=0)list[i]=Object.assign({},list[i],item);else list.push(item);return normalize(list);}
  function solve(records,instances,THREE,iterations){
    const links=normalize(records), byKey=new Map(instances.map(r=>[r.instanceKey,r])); let maxError=0, applied=0;
    for(let pass=0;pass<(iterations||6);pass++){ maxError=0;
      for(const c of links){ if(c.type==='clearance')continue; const A=byKey.get(c.aKey),B=byKey.get(c.bKey);if(!A||!B)continue;
        A.mesh.updateWorldMatrix(true,false);B.mesh.updateWorldMatrix(true,false);
        const pa=A.mesh.localToWorld(V(THREE,c.anchorA)),pb=B.mesh.localToWorld(V(THREE,c.anchorB)),delta=pa.sub(pb);
        if(c.type==='slider'){const axis=V(THREE,c.axisA).transformDirection(A.mesh.matrixWorld).normalize();delta.addScaledVector(axis,-delta.dot(axis));}
        const error=delta.length();maxError=Math.max(maxError,error);if(error<1e-5)continue;
        const half=delta.multiplyScalar(.5);
        moveWorld(A,half.clone().negate(),THREE);moveWorld(B,half,THREE);applied++;
      }
    }
    return {iterations:iterations||6,maxError,applied,active:links.filter(c=>c.type!=='clearance').length};
  }
  function moveWorld(R,delta,THREE){
    const parent=R.mesh.parent;if(!parent)return;
    const origin=new THREE.Vector3(0,0,0),p0=parent.localToWorld(origin.clone()),p1=parent.worldToLocal(p0.clone().add(delta));
    const localDelta=p1.sub(origin);
    if(R.mesh.matrixAutoUpdate){R.mesh.position.add(localDelta);R.mesh.updateMatrix();}
    else {R.mesh.matrix.elements[12]+=localDelta.x;R.mesh.matrix.elements[13]+=localDelta.y;R.mesh.matrix.elements[14]+=localDelta.z;}
    R.mesh.matrixWorldNeedsUpdate=true;R.mesh.updateWorldMatrix(true,false);
    if(R.line){R.line.matrix.copy(R.mesh.matrix);R.line.matrixWorldNeedsUpdate=true;R.line.updateWorldMatrix(true,false);}
  }
  CAD.connectionSolver={normalize,upsert,solve};
})(typeof globalThis!=='undefined'?globalThis:window);