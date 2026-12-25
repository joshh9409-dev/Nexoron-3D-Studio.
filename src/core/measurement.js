/* Pure measurement parsing and calibration helpers shared by the editor and tests. */
(function(root){
'use strict';
const CAD=root.CAD||(root.CAD={}), M=CAD.measurement={};
function fraction(value){
  const s=String(value||'').trim();
  let m=/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(s);
  if(m)return +m[1]+(+m[2]/+m[3]);
  m=/^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if(m)return +m[1]/+m[2];
  return parseFloat(s);
}
M.parseLengthMm=function(raw){
  const s=String(raw||'').trim().replace(/″/g,'"').replace(/['′]/g,'');
  if(!s)return NaN;
  const mm=/([\d./\s]+)\s*mm\b/i.exec(s);
  if(mm)return fraction(mm[1]);
  const inch=/([\d./\s]+)\s*(in|inch|inches|")?\s*$/i.exec(s);
  return inch?fraction(inch[1])*25.4:NaN;
};
M.calibrationFactor=function(measuredMm,actualMm){
  const factor=actualMm/measuredMm;
  return Number.isFinite(factor)&&factor>=.01&&factor<=100?factor:null;
};
})(typeof globalThis!=='undefined'?globalThis:window);
