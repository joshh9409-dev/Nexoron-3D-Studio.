/* Safe, serializable annotation helpers for the design viewport. */
(function(root){
'use strict';
const CAD=root.CAD||(root.CAD={}), A=CAD.annotations={};
const clamp=n=>Math.max(0,Math.min(100,Number.isFinite(+n)?+n:0));
A.normalize=function(rows){
  return (Array.isArray(rows)?rows:[]).filter(n=>n&&typeof n.id==='string'&&n.id.length>0)
    .map(n=>({id:n.id,text:String(n.text||'').trim().slice(0,500),x:clamp(n.x),y:clamp(n.y),...(n.type==='material'?{type:'material',...(n.x2!=null&&n.y2!=null?{x2:clamp(n.x2),y2:clamp(n.y2)}:{})}:n.type==='electrical'?{type:'electrical',symbolId:String(n.symbolId||''),glyph:String(n.glyph||'□').slice(0,16),rotation:((Number(n.rotation)||0)%360+360)%360}:{})}))
    .filter(n=>n.text.length>0);
};
A.create=function(text,x,y,id){
  const value=String(text||'').trim().slice(0,500);
  return value?{id:String(id||''),text:value,x:clamp(x),y:clamp(y)}:null;
};
A.remove=function(rows,id){return A.normalize(rows).filter(n=>n.id!==id);};
A.fromPixel=function(x,y,width,height){
  const w=Number(width),h=Number(height);
  if(!(w>0&&h>0))return {x:0,y:0};
  return {x:clamp(x/w*100),y:clamp(y/h*100)};
};
})(typeof globalThis!=='undefined'?globalThis:window);
