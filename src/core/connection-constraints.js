/* Reviewed assembly connection records and constraint types. */
(function(root){
  'use strict';
  const CAD=root.CAD||(root.CAD={});
  const TYPES=['fixed','hinge','slider','clearance'];
  function normalize(rows){
    if(!Array.isArray(rows)) return [];
    const seen=new Set(), out=[];
    rows.forEach(row=>{
      if(!row||typeof row!=='object') return;
      const a=String(row.a||''), b=String(row.b||''), type=TYPES.includes(row.type)?row.type:'fixed';
      if(!a||!b||a===b) return;
      const key=row.aKey&&row.bKey?[String(row.aKey),String(row.bKey)].sort().join('|'):[a,b].sort().join('|'); if(seen.has(key)) return; seen.add(key);
      out.push({id:String(row.id||('conn-'+key)),a,b,aKey:String(row.aKey||''),bKey:String(row.bKey||''),type,label:String(row.label||''),status:'reviewed',createdAt:Number.isFinite(+row.createdAt)?+row.createdAt:0,parameters:cleanParams(row.parameters),anchorA:vec(row.anchorA),anchorB:vec(row.anchorB),axisA:vec(row.axisA,[1,0,0]),axisB:vec(row.axisB,[1,0,0])});
    });
    return out;
  }
  function vec(v,fallback){return Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(+x))?v.map(Number):fallback||[0,0,0];}\n  function cleanParams(p){
    p=p&&typeof p==='object'?p:{}; const out={};
    ['angle','offset','gap','min','max'].forEach(k=>{if(Number.isFinite(+p[k]))out[k]=+p[k];});
    return out;
  }
  function upsert(rows,record){
    const next=normalize(rows), item=normalize([record])[0]; if(!item) throw new Error('Connection requires two different part IDs');
    const key=item.aKey&&item.bKey?[item.aKey,item.bKey].sort().join('|'):[item.a,item.b].sort().join('|'), i=next.findIndex(x=>(item.aKey&&item.bKey?[x.aKey,x.bKey].sort().join('|'):[x.a,x.b].sort().join('|'))===key);
    if(i>=0) next[i]=Object.assign({},next[i],item); else next.push(item);
    return next;
  }
  function remove(rows,id){return normalize(rows).filter(x=>x.id!==id);}
  CAD.connectionConstraints={TYPES,normalize,upsert,remove,cleanParams};
})(typeof globalThis!=='undefined'?globalThis:window);