/* Nexoron neutral 3D exchange formats: OBJ, binary glTF (GLB), and 3MF.
   Uses the same instance transforms and solid meshes as the existing STL exporter. */
(function(root){
'use strict';
const CAD=root.CAD, T=root.THREE, E=CAD.exporter;
function assemblyGroup(M, scale, defs){
  const only=defs?new Set(defs.map(d=>d.id)):null, group=new T.Group();
  M.insts.forEach(inst=>{
    const d=M.defs.get(inst.def); if(!d || (only&&!only.has(d.id))) return;
    const raw=d.solid.mesh(), geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.BufferAttribute(new Float32Array(raw.pos),3));
    geom.computeVertexNormals();
    const mat=new T.MeshStandardMaterial({color:d.color||'#b8c5d6',roughness:.72,metalness:.08});
    const mesh=new T.Mesh(geom,mat);
    if(inst.m) mesh.applyMatrix4(inst.m);
    mesh.scale.setScalar(scale);
    mesh.updateMatrix();
    mesh.name=d.name||d.id;
    group.add(mesh);
  });
  return group;
}
E.exchangeGroup=assemblyGroup;
E.objFile=function(M,scale,name,defs){
  if(!root.THREE.OBJExporter) throw new Error('OBJ exporter library is not loaded');
  const group=assemblyGroup(M,scale,defs), data=new T.OBJExporter().parse(group);
  return {name:E.safe(name)+'.obj',data};
};
E.glbFile=function(M,scale,name,defs){
  if(!root.THREE.GLTFExporter) return Promise.reject(new Error('GLB exporter library is not loaded'));
  const group=assemblyGroup(M,scale,defs), exporter=new T.GLTFExporter();
  return new Promise((resolve,reject)=>exporter.parse(group,result=>{
    if(!(result instanceof ArrayBuffer)) return reject(new Error('GLB exporter did not return binary data'));
    resolve({name:E.safe(name)+'.glb',data:new Uint8Array(result)});
  },reject,{binary:true,onlyVisible:true,trs:false}));
};
E.threeMFFile=function(M,scale,name,defs){
  const group=assemblyGroup(M,scale,defs), vertices=[], triangles=[];
  group.updateMatrixWorld(true);
  group.children.forEach(mesh=>{
    const p=mesh.geometry.attributes.position, base=vertices.length;
    for(let i=0;i<p.count;i++){
      const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
      vertices.push('<vertex x="'+v.x.toFixed(5)+'" y="'+v.y.toFixed(5)+'" z="'+v.z.toFixed(5)+'"/>');
    }
    for(let i=0;i<p.count;i+=3) triangles.push('<triangle v1="'+(base+i)+'" v2="'+(base+i+1)+'" v3="'+(base+i+2)+'"/>');
  });
  if(!triangles.length) throw new Error('There is no model geometry to export');
  const model='<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">'+String(name).replace(/[&<>"]/g,'')+'</metadata><resources><object id="1" type="model"><mesh><vertices>'+vertices.join('')+'</vertices><triangles>'+triangles.join('')+'</triangles></mesh></object></resources><build><item objectid="1"/></build></model>';
  const files=[
    {name:'[Content_Types].xml',data:'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/3D/3dmodel.model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'},
    {name:'_rels/.rels',data:'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'},
    {name:'3D/3dmodel.model',data:model}
  ];
  return {name:E.safe(name)+'.3mf',data:CAD.zip(files)};
};
})(typeof globalThis!=='undefined'?globalThis:window);
