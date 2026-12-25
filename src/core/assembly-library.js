/* Reusable assembly records and safe ID remapping for Nexoron. */
(function(root){
'use strict';
const CAD=root.CAD||(root.CAD={}), api=CAD.assemblyLibrary={};
const KEY='nexoron.private-assemblies.v1';
const clone=x=>JSON.parse(JSON.stringify(x));
const uid=()=> 'asm_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7);
api.read=function(){
  try{const rows=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(rows)?rows:[];}
  catch(_){return [];}
};
api.write=function(rows){
  if(!Array.isArray(rows))throw new Error('Assembly library must be a list');
  localStorage.setItem(KEY,JSON.stringify(rows.slice(0,100)));
  return true;
};
api.create=function(spec,opts){
  if(!spec||typeof spec!=='object'||!Array.isArray(spec.parts)||!spec.parts.length)throw new Error('A non-empty design is required');
  opts=opts||{};
  const transforms=CAD.instanceTransforms?CAD.instanceTransforms.normalize(opts.instanceTransforms||{}):clone(opts.instanceTransforms||{});
  const constraints=CAD.connectionConstraints?CAD.connectionConstraints.normalize(opts.connectionConstraints||[]):clone(opts.connectionConstraints||[]);
  const explodedLayout={};
  (spec.parts||[]).forEach(p=>(p.instances||[]).forEach((inst,i)=>{
    const idx=Number.isInteger(inst.qtyIdx)&&inst.qtyIdx>0?inst.qtyIdx:i+1;
    if(Array.isArray(inst.ex)&&inst.ex.length===3)explodedLayout[String(p.id)+'#'+idx]=inst.ex.map(n=>Number.isFinite(+n)?+n:0);
  }));
  return {id:uid(),kind:'nexoron-assembly',schema:1,name:String(opts.name||spec.name||'Untitled assembly').trim().slice(0,100)||'Untitled assembly',
    createdAt:Date.now(),updatedAt:Date.now(),version:Number.isInteger(opts.version)&&opts.version>0?opts.version:1,parentId:typeof opts.parentId==='string'?opts.parentId:null,spec:clone(spec),ov:clone(opts.ov||{}),instanceTransforms:transforms,
    connectionConstraints:constraints,explodedLayout};
};
api.importInto=function(base,record){
  if(!base||!Array.isArray(base.parts)||!record||record.kind!=='nexoron-assembly'||!record.spec||!Array.isArray(record.spec.parts))throw new Error('Invalid assembly or destination design');
  const out=clone(base), src=clone(record.spec), suffix=uid().slice(4), partMap={}, groupMap={}, materialMap={}, paramMap={};
  (src.parts||[]).forEach(p=>{if(!p||!p.id)throw new Error('Assembly contains a part without an ID');partMap[p.id]='imp_'+suffix+'_'+p.id;});
  (src.groups||[]).forEach(g=>{if(g&&g.id)groupMap[g.id]='imp_'+suffix+'_'+g.id;});
  (Object.keys(src.materials||{})).forEach(k=>{materialMap[k]=Object.prototype.hasOwnProperty.call(out.materials||{},k)?'imp_'+suffix+'_'+k:k;});
  Object.keys(src.params||{}).forEach(k=>{paramMap[k]=Object.prototype.hasOwnProperty.call(out.params||{},k)?'IMP_'+suffix.toUpperCase()+'_'+k:k;});
  const remap=(v,key)=>{
    if(Array.isArray(v))return v.map(x=>remap(x,key));
    if(!v||typeof v!=='object')return v;
    const o={};Object.keys(v).forEach(k=>{let x=v[k];
      if(typeof x==='string'&&['a','b','partId','def','cutId','addId','sourcePartId','targetPartId'].includes(k)&&partMap[x])x=partMap[x];
      else if(typeof x==='string'&&k==='material'&&materialMap[x])x=materialMap[x];
      else if(typeof x==='string'&&['grp','group'].includes(k)&&groupMap[x])x=groupMap[x];
      else if(typeof x==='string'&&['aKey','bKey'].includes(k)){const m=/^(.+)#(\d+)$/.exec(x);if(m&&partMap[m[1]])x=partMap[m[1]]+'#'+m[2];}
      else if(typeof x==='string'&&(Object.prototype.hasOwnProperty.call(paramMap,x)||/[+*/()-]/.test(x))){x=x.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g,t=>paramMap[t]||t);}
      else if(k==='id'&&typeof x==='string'&&String(v.type||'').length&&String(v.id).startsWith('conn-'))x='conn-'+suffix+'-'+x.slice(5);
      o[k]=remap(x,k);
    });return o;
  };
  const assemblyId='assembly_'+suffix;
  const parts=src.parts.map(p=>{const q=remap(p);q.id=partMap[p.id];q.assemblyId=assemblyId;return q;});
  out.parts=out.parts.concat(parts);
  out.groups=Array.isArray(out.groups)?out.groups:[];
  (src.groups||[]).forEach(g=>out.groups.push(remap(g)));
  out.materials=Object.assign({},out.materials||{});Object.keys(src.materials||{}).forEach(k=>{out.materials[materialMap[k]]=clone(src.materials[k]);});
  out.params=Object.assign({},out.params||{});Object.keys(src.params||{}).forEach(k=>{out.params[paramMap[k]]=typeof src.params[k]==='string'?src.params[k].replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g,t=>paramMap[t]||t):clone(src.params[k]);});
  const importedTransforms={};
  Object.keys(record.instanceTransforms||{}).forEach(key=>{const m=/^(.+)#(\d+)$/.exec(key);if(m&&partMap[m[1]])importedTransforms[partMap[m[1]]+'#'+m[2]]=clone(record.instanceTransforms[key]);});
  const transforms=Object.assign({},CAD.instanceTransforms?CAD.instanceTransforms.normalize(base.instanceTransforms||{}):base.instanceTransforms||{},importedTransforms);
  const constraints=(CAD.connectionConstraints?CAD.connectionConstraints.normalize(base.connectionConstraints||[]):clone(base.connectionConstraints||[])).concat((record.connectionConstraints||[]).map(c=>remap(c)));
  return {spec:out,instanceTransforms:transforms,connectionConstraints:CAD.connectionConstraints?CAD.connectionConstraints.normalize(constraints):constraints,partMap,groupMap,assemblyId};
};
})(typeof window!=='undefined'?window:globalThis);
