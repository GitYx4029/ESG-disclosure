/* =========================================================
   ESG 披露收资工具 · 前端逻辑
   数据持久化：localStorage（按报告年度归档）
   ========================================================= */

/* ---------------- 存储 ---------------- */
const LS_KEY = 'esgTool.v1';

function loadStore(){
  try{
    const s = JSON.parse(localStorage.getItem(LS_KEY));
    if(s && s.years) return s;
  }catch(e){}
  return {
    schemaVersion: 2,
    meta: { year: String(new Date().getFullYear()) },
    stdSel: ['hkex'],
    ratingSel: [],
    offices: [],   // 正式项目默认空白；演示数据只通过测试种子或导入进入
    years: {},   // { '2025': { values: { 'hkex:H2': {v:'', t:''} }, facts:{} } }
    flags: {}    // 待复核标记 { '2025:hkex:H2': true }
  };
}
let store = loadStore();
store.schemaVersion = 2;
if(!Array.isArray(store.offices)) store.offices = [];
/* 结构迁移：部门清单 + 指标级归口/来源（项目级、跨年度稳定，免年年重填） */
if(!store.depts) store.depts = [];
if(!store.itemMeta) store.itemMeta = {};
if(!store.checked) store.checked = {};   // 已核对 { 'year:std:code': true }
if(!store.diagnosis) store.diagnosis = { items:{} }; // 诊断人工复核 { 'year:std:code': {...} }
if(!store.ui) store.ui = {};             // 界面偏好（基本信息折叠等）
let saveTimer = null;
function save(){
  clearTimeout(saveTimer);
  saveTimer = setTimeout(()=>localStorage.setItem(LS_KEY, JSON.stringify(store)), 200);
}
function yearData(y){
  y = y || store.meta.year || '2025';
  if(typeof FactEngine !== 'undefined') return FactEngine.yearData(store, y);
  if(!store.years[y]) store.years[y] = { values:{} };
  if(!store.years[y].details) store.years[y].details = {};
  return store.years[y];
}
const vkey = (std, code) => std + ':' + code;
function getVal(std, code, y){
  const year = y || store.meta.year || '2025';
  return typeof FactEngine !== 'undefined'
    ? FactEngine.effectiveValue(store, std, code, year)
    : (yearData(year).values[vkey(std, code)] || {});
}
function effectiveItemMeta(std, code, y){
  return typeof FactEngine !== 'undefined'
    ? FactEngine.effectiveMeta(store, std, code, y || store.meta.year)
    : (store.itemMeta[vkey(std, code)] || {});
}
function factLink(std, code, y){
  return typeof FactEngine !== 'undefined' ? FactEngine.linkInfo(store, std, code, y || store.meta.year) : null;
}
function isFilled(v){ return !!((v.v && String(v.v).trim()) || (v.t && String(v.t).trim())); }
function flagKey(std, code){ return (store.meta.year||'') + ':' + std + ':' + code; }

/* ---------------- 部门归口 / 证据来源 ---------------- */
function deptNames(){ return (store.depts||[]).map(d=>d.name).filter(n=>n && n.trim()); }
function itemMeta(std, code){
  const k = vkey(std, code);
  if(!store.itemMeta[k]) store.itemMeta[k] = {};
  return store.itemMeta[k];
}
function deptOptionsHtml(cur){
  return '<option value="">未指定部门</option>' +
    deptNames().map(n=>'<option value="'+esc(n)+'"'+(n===cur?' selected':'')+'>'+esc(n)+'</option>').join('');
}
window.onSrc = function(std, code, field, el){
  itemMeta(std, code)[field] = el.value;
  save();
};
function srcLineHtml(std, code){
  const local = store.itemMeta[vkey(std, code)] || {}, m = effectiveItemMeta(std, code);
  const id = std + "','" + code;
  const linked = m.link && m.link.active;
  return '<div class="src-line"><span class="k">归口 / 来源</span>'+
    '<select class="select" title="责任部门（在基本信息 · 部门清单中维护）" onchange="onSrc(\''+id+'\',\'dept\',this)">'+deptOptionsHtml(local.dept||m.dept||'')+'</select>'+
    '<input class="input" placeholder="'+esc(linked&&m.src ? '留空则沿用同源来源：'+m.src : '证据来源说明：例 取自HR花名册 / 财务总账；协同部门可写在这里')+'" value="'+esc(local.src||'')+'" oninput="onSrc(\''+id+'\',\'src\',this)"></div>'+
    (linked ? '<div class="fact-source-note">同源来源：'+esc(m.src||'待补')+(m.fact&&m.fact.scope?' · 范围：'+esc(m.fact.scope):'')+'</div>' : '');
}
window.applyTopicDept = function(std, codesCsv, selId){
  const v = document.getElementById(selId).value;
  if(!v){ alert('请先选择要应用的责任部门'); return; }
  codesCsv.split(',').forEach(c=>{ itemMeta(std, c).dept = v; });
  save();
  renderBody();
};
function deptBatchInline(std, ti, items){
  if(!deptNames().length) return '';
  const selId = 'db-'+viewMode+'-'+ti;
  const codes = items.map(i=>i.code).join(',');
  return '<span class="blk-dept" onclick="event.stopPropagation()">'+
    '<select class="select" id="'+selId+'" title="选择部门后批量应用到本议题全部指标">'+deptOptionsHtml('')+'</select>'+
    '<button class="blk-apply" onclick="applyTopicDept(\''+std+'\',\''+codes+'\',\''+selId+'\')">批量归口 '+items.length+' 项</button></span>';
}

/* ---------------- 明细台账（自下而上：拆解 → 自动汇总 → 勾稽） ---------------- */
function detailRows(std, code, y){
  const year = y || store.meta.year, own = yearData(year).details[vkey(std, code)];
  if(own) return own;
  const li = factLink(std, code, year);
  if(li && li.active && typeof FactEngine !== 'undefined'){
    const f = FactEngine.fact(store, li.mapping.factId, year);
    return f.detailFrom ? (yearData(year).details[f.detailFrom] || null) : null;
  }
  return null;
}
function hasDetails(std, code){ const r = detailRows(std, code); return !!(r && r.length); }
function detailSum(std, code){
  const rows = detailRows(std, code);
  if(!rows || !rows.length) return null;
  let sum = 0, hasNum = false;
  rows.forEach(r=>{
    const n = parseFloat(String(r.val||'').replace(/,/g,''));
    if(!isNaN(n)){ sum += n; hasNum = true; }
  });
  return hasNum ? +sum.toFixed(6) : null;
}
function syncDetailSum(std, code){
  const s = detailSum(std, code);
  if(s===null) return;
  const k = vkey(std, code), yd = yearData(), li = factLink(std, code);
  if(li && li.active){
    const f = FactEngine.fact(store, li.mapping.factId, store.meta.year);
    f.v = String(s);
    if(!f.detailFrom) f.detailFrom = k;
  }else{
    if(!yd.values[k]) yd.values[k] = {};
    yd.values[k].v = String(s);
  }
  save();
  const inp = document.querySelector('[data-in="'+std+':'+code+'"]');
  if(inp) inp.value = String(s);
  const ds = document.querySelector('[data-dsum="'+std+':'+code+'"]');
  if(ds) ds.textContent = fmtNum(s);
}
/* 显示层千分位（存储与输入框仍用原始值） */
function fmtNum(n){
  const x = Number(n);
  return isNaN(x) ? String(n) : x.toLocaleString('zh-CN', { maximumFractionDigits: 6 });
}
/* 导出层：可解析为数字的写为数值类型，便于 Excel 内直接公式汇总 */
function numOr(v){
  const s = String(v==null?'':v).trim();
  if(!s) return '';
  const n = parseFloat(s.replace(/,/g,''));
  return isNaN(n) ? s : n;
}
window.detailAdd = function(std, code){
  const yd = yearData(), k = vkey(std, code), li = factLink(std, code);
  if(li && li.active) FactEngine.fact(store, li.mapping.factId, store.meta.year).detailFrom = k;
  if(!yd.details[k]) yd.details[k] = [];
  yd.details[k].push({ name:'', val:'', unit:'', note:'' });
  save(); renderBody();
};
window.onDetail = function(std, code, i, field, el){
  const rows = detailRows(std, code);
  if(!rows || !rows[i]) return;
  rows[i][field] = el.value;
  if(field==='val'){ syncDetailSum(std, code); } else { save(); }
  if(field==='unit'){ refreshDetailWarn(std, code, el); }
  refreshStatus(std, code); refreshProgress();
};
/* 编辑明细单位后即时刷新「单位混排」警告（就地更新，不重渲整表以免丢失输入焦点） */
function refreshDetailWarn(std, code, el){
  const box = el.closest('.dt-box'); if(!box) return;
  const sumEl = box.querySelector('.dt-sum'); if(!sumEl) return;
  const rows = detailRows(std, code) || [];
  const units = [];
  rows.forEach(r=>{ const u=(r.unit||'').trim(); if(u && units.indexOf(u)<0) units.push(u); });
  const mixed = units.length>1;
  sumEl.classList.toggle('dt-warn', mixed);
  let warn = sumEl.querySelector('.dt-warnline');
  if(mixed){
    if(!warn){ warn = document.createElement('div'); warn.className = 'dt-warnline'; sumEl.appendChild(warn); }
    warn.textContent = '⚠ 明细单位不一致（' + units.join('、') + '），请确认已统一口径后再汇总';
  }else if(warn){ warn.remove(); }
}
window.detailDel = function(std, code, i){
  const yd = yearData(), k = vkey(std, code);
  if(!yd.details[k]) return;
  yd.details[k].splice(i,1);
  if(!yd.details[k].length) delete yd.details[k];
  syncDetailSum(std, code);
  save(); renderBody();
};
function detailsHtml(std, it){
  if(it.type==='text') return '';
  const rows = detailRows(std, it.code) || [];
  if(!rows.length){
    return '<div class="dt-box"><span class="dt-toggle" onclick="detailAdd(\''+std+"','"+it.code+'\')">＋ 明细台账（按子项拆解，自动汇总）</span></div>';
  }
  const sum = detailSum(std, it.code);
  const units = [];
  rows.forEach(r=>{ const u=(r.unit||'').trim(); if(u && units.indexOf(u)<0) units.push(u); });
  const mixed = units.length>1;
  return '<div class="dt-box open"><div class="dt-rows">'+rows.map((r,i)=>
    '<div class="dt-row">'+
    '<input class="input dt-name" placeholder="子项（例：北京办公室 / 一车间）" value="'+esc(r.name||'')+'" oninput="onDetail(\''+std+"','"+it.code+'\','+i+',\'name\',this)">'+
    '<input class="input dt-val" placeholder="数值" value="'+esc(r.val||'')+'" oninput="onDetail(\''+std+"','"+it.code+'\','+i+',\'val\',this)">'+
    '<input class="input dt-unit" placeholder="单位" value="'+esc(r.unit||'')+'" oninput="onDetail(\''+std+"','"+it.code+'\','+i+',\'unit\',this)">'+
    '<input class="input dt-note" placeholder="备注 / 来源" value="'+esc(r.note||'')+'" oninput="onDetail(\''+std+"','"+it.code+'\','+i+',\'note\',this)">'+
    '<button class="tool-btn dt-del" onclick="detailDel(\''+std+"','"+it.code+'\','+i+')">✕</button></div>'
  ).join('')+'</div>'+
  '<div class="dt-sum'+(mixed?' dt-warn':'')+'">Σ 自动汇总 = <b data-dsum="'+std+':'+it.code+'">'+(sum===null?'—':fmtNum(sum))+'</b> '+esc(it.unit||'')+
    '<span class="dt-add" onclick="detailAdd(\''+std+"','"+it.code+'\')">＋ 再加一行</span>'+
    (mixed?'<div class="dt-warnline">⚠ 明细单位不一致（'+esc(units.join('、'))+'），请确认已统一口径后再汇总</div>':'')+
  '</div></div>';
}

/* ---------------- 通用工具 ---------------- */
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }
function shortName(k){
  return { hkex:'港交所ESG守则', mof:'财政部披露准则', exchange:'沪深北指引', issb:'ISSB（S1/S2）' }[k] || k;
}
function stdByName(n){
  const m = { '港交所ESG守则':'hkex', '财政部披露准则':'mof', '沪深北指引':'exchange', 'ISSB（S1/S2）':'issb' };
  if(m[n]) return m[n];
  if(/^H\d/.test(n)) return 'hkex';
  if(/^M\d/.test(n)) return 'exchange';
  if(/^F\d/.test(n)) return 'mof';
  if(/^I\d/.test(n)) return 'issb';
  return null;
}
function countItems(std){ return std.topics.reduce((n,t)=>n+t.items.length, 0); }
function countType(std, type){ return std.topics.reduce((n,t)=>n+t.items.filter(i=>i.type===type).length, 0); }
function countFilled(stdKey){
  let n = 0;
  STANDARDS[stdKey].topics.forEach(t=>t.items.forEach(it=>{ if(isFilled(getVal(stdKey, it.code))) n++; }));
  return n;
}
const STD_ORDER = ['exchange','hkex','mof','issb'];
function selectedStds(){ return STD_ORDER.filter(k=>store.stdSel.includes(k)); }
function selectedRatings(){ return store.ratingSel.slice(); }
function typeInfo(t){
  if(t==='num') return ['t-num','定量'];
  if(t==='text') return ['t-txt','定性'];
  return ['t-mix','定性/定量'];
}
function useTagsHtml(stdKey, code){
  const uses = RATING_MAP[stdKey+':'+code] || [];
  if(!uses.length) return '';
  const selR = selectedRatings();
  return '<span class="use-wrap">同时用于：' + uses.map(u=>'<b class="'+(selR.includes(u)?'on':'')+'">'+u+'</b>').join(' · ') + '</span>';
}
function cardTitle(it){
  const lv2 = it.lv2 ? '<span class="lv2">'+esc(it.lv2)+' › </span>' : '';
  return it.name ? lv2 + '<span class="it-name">'+esc(it.name)+'</span>' : '';
}
function metaHtml(it){
  if(!it.hint) return '';
  return '<div class="hint"><span class="k">填写提示</span>　'+esc(it.hint)+'</div>';
}

/* ---------------- 指标值读写（供内联事件调用） ---------------- */
window.detachFact = function(std, code){
  FactEngine.setLink(store, std, code, store.meta.year, 'detach');
  save(); renderBody();
};
window.confirmFactLink = function(std, code){
  const li = factLink(std, code), local = yearData().values[vkey(std,code)] || {};
  const f = FactEngine.fact(store, li.mapping.factId, store.meta.year);
  if(!String(f.v||'').trim()){ alert('请先在「同源数据中心」填写该源事实的数值'); return; }
  if(String(local.v||'').trim() && String(local.v).trim()!==String(f.v).trim() &&
    !confirm('本指标已有不同数值。重新引用后将以源事实值为准。是否继续？')) return;
  FactEngine.setLink(store, std, code, store.meta.year, 'confirm');
  store.flags[flagKey(std,code)] = true;
  if(store.checked) delete store.checked[flagKey(std,code)];
  save(); renderBody(); refreshProgress();
};
window.onVal = function(std, code, field, el){
  const k = vkey(std, code), yd = yearData(), li = factLink(std, code);
  if(li && li.active) FactEngine.setLink(store, std, code, store.meta.year, 'detach');
  if(!yd.values[k]) yd.values[k] = {};
  yd.values[k][field] = el.value;
  save();
  refreshStatus(std, code);
  refreshProgress();
};
/* 状态循环：未填/已填 → 待复核 → 已核对 → 取消（回到原态） */
window.toggleFlag = function(std, code){
  const k = flagKey(std, code);
  if(store.checked && store.checked[k]){ delete store.checked[k]; }
  else if(store.flags[k]){ delete store.flags[k]; store.checked[k] = true; }
  else{ store.flags[k] = true; }
  save();
  refreshStatus(std, code);
  refreshProgress();
};
window.applyPrev = function(std, code){
  const prevY = String(parseInt(store.meta.year) - 1);
  const prev = getVal(std, code, prevY);
  if(!prev.v) return;
  const k = vkey(std, code), yd = yearData(), li = factLink(std, code);
  if(li && li.active) FactEngine.setLink(store, std, code, store.meta.year, 'detach');
  if(!yd.values[k]) yd.values[k] = {};
  yd.values[k].v = prev.v;
  save();
  const inp = document.querySelector('[data-in="'+std+':'+code+'"]');
  if(inp) inp.value = prev.v;
  refreshStatus(std, code);
  refreshProgress();
  const yoy = document.querySelector('[data-yoy="'+std+':'+code+'"]');
  if(yoy) yoy.outerHTML = yoyHtml(std, { code: code, unit: (findItem(std, code)||{}).unit });
};
function findItem(std, code){
  let found = null;
  STANDARDS[std].topics.forEach(t=>t.items.forEach(it=>{ if(it.code===code) found = it; }));
  return found;
}
function statusOf(std, code){
  if(store.checked && store.checked[flagKey(std, code)]) return ['st-ok','已核对'];
  if(store.flags[flagKey(std, code)]) return ['st-check','待复核'];
  const v = getVal(std, code);
  if(v._factId && isFilled(v)) return ['st-check','待复核'];
  return isFilled(v) ? ['st-done','已填'] : ['st-todo','未填'];
}
function refreshStatus(std, code){
  const el = document.querySelector('[data-st="'+std+':'+code+'"]');
  if(!el) return;
  const [cls, txt] = statusOf(std, code);
  el.className = 'st ' + cls;
  el.textContent = txt;
  el.title = txt==='待复核' ? '点击标记为已核对' : txt==='已核对' ? '点击取消已核对' : '点击标记为待复核';
}

/* ---------------- 进度与区块圆点 ---------------- */
let pillTimer = null;
function refreshProgress(){
  if(inPreview) return;
  const stdKey = activeStd;
  if(!stdKey || !STANDARDS[stdKey]) return;
  const total = countItems(STANDARDS[stdKey]);
  const filled = countFilled(stdKey);
  const reviewing = Object.keys(store.flags).filter(k=>k.indexOf((store.meta.year||'')+':'+stdKey+':')===0).length;
  const slot = document.getElementById('pgSlot');
  if(slot) slot.innerHTML =
    '<div class="progress-wrap"><div class="progress-bar"><i style="width:'+Math.round(filled/total*100)+'%"></i></div>'+
    '<span class="progress-txt">已填 '+filled+' / '+total+' · 待复核 '+reviewing+'</span></div>';
  clearTimeout(pillTimer);
  pillTimer = setTimeout(()=>{ renderTopicPills(); renderDiagBar(); }, 400);
  const dd = document.getElementById('deptDash');
  if(dd && dd.style.display==='block') renderDeptDash();
}

/* ---------------- 分派总览（部门 × 进度矩阵 + 未归口清单） ---------------- */
window.toggleDeptDash = function(){
  const el = document.getElementById('deptDash');
  if(!el) return;
  const show = el.style.display !== 'block';
  el.style.display = show ? 'block' : 'none';
  if(show) renderDeptDash();
};
function renderDeptDash(){
  const el = document.getElementById('deptDash');
  if(!el) return;
  const sel = selectedStds();
  if(!sel.length){ el.innerHTML = '<div class="empty-hint">请先保存披露标准选择</div>'; return; }
  const stat = {};
  const unassigned = [];
  sel.forEach(k=>STANDARDS[k].topics.forEach(t=>t.items.forEach(it=>{
    const im = effectiveItemMeta(k,it.code);
    const d = (im.dept||'').trim() || '未指定部门';
    if(!stat[d]) stat[d] = { total:0, filled:0, checked:0 };
    stat[d].total++;
    if(isFilled(getVal(k, it.code))) stat[d].filled++;
    if(store.checked && store.checked[flagKey(k, it.code)]) stat[d].checked++;
    if(d==='未指定部门') unassigned.push({ std:k, code:it.code, name:it.name||'', topic:t.name });
  })));
  const rows = Object.keys(stat).sort((a,b)=>
      a==='未指定部门' ? 1 : b==='未指定部门' ? -1 : stat[b].total - stat[a].total)
    .map(d=>'<tr><td>'+esc(d)+'</td><td>'+stat[d].total+'</td><td>'+stat[d].filled+'</td><td>'+stat[d].checked+'</td>'+
      '<td><div class="progress-bar" style="width:110px"><i style="width:'+Math.round(stat[d].filled/stat[d].total*100)+'%"></i></div></td></tr>').join('');
  let ua = '';
  if(unassigned.length){
    ua = '<div class="dd-ua"><b>未归口 '+unassigned.length+' 项</b><span class="dd-ua-tip">（点标签跳转对应标准，在议题顶部可批量归口）</span>'+
      unassigned.slice(0,20).map(u=>'<span class="dp-gap dd-jump" onclick="jumpStd(\''+u.std+'\')">'+u.code+' '+esc(u.name||u.topic)+'</span>').join('')+
      (unassigned.length>20 ? '<span class="dp-more">… 等共 '+unassigned.length+' 项</span>' : '')+'</div>';
  }
  el.innerHTML = '<table class="pv"><tr><th>部门</th><th>归口指标</th><th>已填</th><th>已核对</th><th>填报进度</th></tr>'+rows+'</table>'+ua;
}
function topicDot(t, stdKey){
  const done = t.items.filter(i=>isFilled(getVal(stdKey, i.code))).length;
  const r = t.items.length ? done/t.items.length : 0;
  return r>=0.99 ? 'dot-g' : r>0 ? 'dot-y' : 'dot-gy';
}

/* ---------------- 输入区渲染 ---------------- */
function factBadgeHtml(std, code, v){
  const li = factLink(std, code);
  if(!li) return '';
  if(li.active){
    return '<div class="fact-link-badge linked">⌘ 引用源事实「'+esc(FactEngine.DEF_MAP[li.mapping.factId].name)+'」· '+(li.mapping.mode==='pending'?'已确认复用':'精确复用')+
      ' <button type="button" onclick="detachFact(\''+std+"','"+code+'\')">脱离引用</button></div>'+
      (v._factError?'<div class="fact-link-badge conflict">⚠ '+esc(v._factError)+'</div>':'');
  }
  if(li.mapping.mode==='pending' && !li.detached){
    return '<div class="fact-link-badge pending">名称相近但口径需确认；不会自动带值。 <button type="button" onclick="confirmFactLink(\''+std+"','"+code+'\')">确认并引用</button></div>';
  }
  if(li.detached) return '<div class="fact-link-badge">已保留本指标独立值。 <button type="button" onclick="confirmFactLink(\''+std+"','"+code+'\')">重新引用源事实</button></div>';
  return '';
}
function inputFor(std, it){
  const v = getVal(std, it.code);
  const id = std + "','" + it.code, li = factLink(std, it.code);
  const linked = !!(li && li.active && !v._factError), detailLocked = hasDetails(std, it.code);
  const locked = detailLocked || linked;
  const lockTitle = detailLocked ? '由明细台账自动汇总，请在下方明细台账中修改' : '当前值引用同源数据中心；如需单独修改请先脱离引用';
  const numInput = ph=>'<input class="input'+(locked?' dt-locked':'')+'" data-in="'+std+':'+it.code+'"'+
    (locked?' readonly title="'+lockTitle+'"':'')+
    ' placeholder="'+ph+'" value="'+esc(v.v||'')+'" oninput="onVal(\''+id+'\',\'v\',this)">';
  if(it.type==='num')
    return factBadgeHtml(std,it.code,v)+'<div class="input-line">'+numInput('填写汇总数值')+'<span class="unit">'+esc(it.unit||'')+'</span></div>'+detailsHtml(std, it);
  if(it.type==='text')
    return '<textarea class="ta" data-in="'+std+':'+it.code+'" placeholder="填写汇总后的定性描述（可粘贴要点，系统不做字数限制）" oninput="onVal(\''+id+'\',\'t\',this)">'+esc(v.t||'')+'</textarea>';
  return factBadgeHtml(std,it.code,v)+'<div class="input-line">'+numInput('定量部分：填写汇总数值')+'<span class="unit">'+esc(it.unit||'')+'</span></div>'+
         '<textarea class="ta" data-in-t="'+std+':'+it.code+'" placeholder="定性部分：填写文字描述" oninput="onVal(\''+id+'\',\'t\',this)">'+esc(v.t||'')+'</textarea>'+
         detailsHtml(std, it);
}
function yoyHtml(std, it){
  const prevY = String(parseInt(store.meta.year) - 1);
  const prev = getVal(std, it.code, prevY);
  const pv = (prev.v||'').trim();
  if(!pv) return '';
  const cur = (getVal(std, it.code).v||'').trim();
  let cmp = '';
  const pn = parseFloat(pv.replace(/,/g,'')), cn = parseFloat(cur.replace(/,/g,''));
  if(!isNaN(pn) && !isNaN(cn) && pn!==0 && cur){
    const d = (cn-pn)/pn*100;
    cmp = ' 同比 ' + (d>=0?'+':'') + d.toFixed(1) + '%' + (Math.abs(d)>30 ? ' <span class="warn">⚠ 波动超±30%，建议备注原因</span>' : '');
  }
  return '<div class="yoy" data-yoy="'+std+':'+it.code+'">上年同期：'+esc(pv)+' '+esc(it.unit||'')+
    ' <span class="ref" onclick="applyPrev(\''+std+"','"+it.code+'\')">↻ 一键引用</span>'+cmp+'</div>';
}

/* ---------------- 视图状态 ---------------- */
let activeStd = null;
let activeTopic = null;
let inPreview = false;
let viewMode = 'topic';   // topic | num | txt | mix

/* 主题组折叠状态（定量批量 / 定性撰写 / 定性定量视图，按 视图|标准|议题序号 记忆） */
const collapsedTopics = new Set();
window.toggleBlkRow = function(tr, key){
  const hide = tr.classList.toggle('off');
  if(hide) collapsedTopics.add(key); else collapsedTopics.delete(key);
  let n = tr.nextElementSibling;
  while(n && !n.classList.contains('blk')){ n.style.display = hide ? 'none' : ''; n = n.nextElementSibling; }
};
window.toggleTopicSec = function(hd, key){
  const hide = hd.parentNode.classList.toggle('collapsed');
  if(hide) collapsedTopics.add(key); else collapsedTopics.delete(key);
};

/* ---------------- 初步诊断：读取当前填报与核对状态，原生议题联动 ---------------- */
let DIAGNOSIS = null;
let gapsOnly = false;
let diagOpen = false;
const DG_STATUS = { full:'资料齐备', part:'资料待补', none:'未收资', pending:'适用性待确认', na:'无适用指标' };
function rebuildDiagnosis(){
  if(typeof DiagnosisEngine === 'undefined') return null;
  DIAGNOSIS = DiagnosisEngine.build(store, STANDARDS, selectedStds());
  return DIAGNOSIS;
}
function diagOfTopicName(name, stdKey){
  if(!DIAGNOSIS) rebuildDiagnosis();
  const key = stdKey || activeStd;
  const s = DIAGNOSIS && DiagnosisEngine.findStandard(DIAGNOSIS, key);
  if(!s || s.key!==key) return null;
  return s.topics.find(t=>t.name===name) || null;
}
function diagGapOfTopicName(name, stdKey){
  const d = diagOfTopicName(name, stdKey);
  return (d && (d.gaps.length>0 || d.pending>0)) ? d : null;
}
function renderDiagBar(){
  const bar = document.getElementById('diagBar');
  if(!bar) return;
  const d = rebuildDiagnosis();
  if(!d || !d.standards.length){
    bar.innerHTML = '<div class="diagbar"><span class="dg-tag">初步诊断</span><span class="dg-sum">请先保存至少一项披露标准</span></div>';
    return;
  }
  const o = d.overall;
  let detail = '';
  if(diagOpen){
    detail = '<div class="diag-detail"><div class="dd-meta">'+esc(d.meta.company)+' · '+esc(d.meta.year)+' 年度 · '+esc(d.note)+'</div>'+
      d.standards.map(s=>
        '<div class="dd-row"><span class="dd-name">'+esc(shortName(s.key))+'</span>'+
        '<span class="dd-gaps">'+s.topics.filter(t=>t.gaps.length || t.pending).map(t=>
          '<span class="dp-gap">'+esc(t.name)+'：缺口 '+t.gaps.length+(t.pending?' · 待确认 '+t.pending:'')+'</span>'
        ).join('')+'</span></div>'
      ).join('')+'</div>';
  }
  bar.innerHTML =
    '<div class="diagbar">'+
    '<span class="dg-tag">底稿诊断</span>'+
    '<span class="dg-sum">适用 '+o.applicable+' 项：资料齐备 '+o.full+' · 资料待补 '+o.part+' · <b class="dg-warn">未收资 '+o.none+'</b>'+
      (o.pending?' · 待确认 '+o.pending:'')+(o.na?' · 不适用 '+o.na:'')+'</span>'+
    '<span class="dg-act">'+
      '<button class="tool-btn'+(gapsOnly?' dg-on':'')+'" id="btnGaps" onclick="toggleGaps()">'+(gapsOnly?'✕ 取消只看缺口':'◎ 仅看诊断缺口')+'</button>'+
      '<a class="dg-link" href="diagnosis.html" target="_blank">打开诊断工作台 ↗</a>'+
      '<button class="dg-fold" onclick="toggleDiagDetail()">'+(diagOpen?'收起 ▴':'展开 ▾')+'</button>'+
    '</span></div>'+detail;
}
window.toggleGaps = function(){ gapsOnly=!gapsOnly; renderDiagBar(); renderBody(); };
window.toggleDiagDetail = function(){ diagOpen=!diagOpen; renderDiagBar(); };

/* ---------------- 页签 ---------------- */
function renderTabs(){
  const sel = selectedStds();
  const tabs = document.getElementById('stdTabs');
  tabs.innerHTML = '';
  sel.forEach(k=>{
    const b = document.createElement('button');
    const active = !inPreview && activeStd===k;
    b.type = 'button';
    b.className = 'std-tab std-' + k + (active ? ' active' : '');
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
    b.dataset.std = k;
    b.innerHTML = shortName(k) + ' <span class="cnt">' + countItems(STANDARDS[k]) + ' 项指标</span>';
    b.onclick = ()=>{ activeStd=k; inPreview=false; activeTopic=null; render(); scrollToFill(); };
    tabs.appendChild(b);
  });
  const pv = document.createElement('button');
  pv.type = 'button';
  pv.className = 'std-tab preview-tab' + (inPreview ? ' active' : '');
  pv.setAttribute('aria-pressed', inPreview ? 'true' : 'false');
  pv.textContent = '汇总预览';
  pv.onclick = ()=>{ inPreview=true; render(); scrollToFill(); };
  tabs.appendChild(pv);
}
function scrollToFill(){
  const el = document.getElementById('fill');
  if(el) el.scrollIntoView({ behavior:'smooth', block:'start' });
}

/* ---------------- 议题导航 ---------------- */
function topicGroupOf(name){
  const m = String(name||'').match(/^(E|S|G|通用)\s*·/);
  return m ? m[1] : 'other';
}
function topicDisplayName(name){
  return String(name||'').replace(/^(E|S|G|通用)\s*·\s*/,'');
}
function renderTopicPills(topics){
  if(inPreview || viewMode!=='topic') return;
  const std = STANDARDS[activeStd];
  if(!std) return;
  if(!topics) topics = (gapsOnly && DIAGNOSIS) ? std.topics.filter(t=>diagGapOfTopicName(t.name)) : std.topics;
  const row = document.getElementById('topicRow');
  const cur = activeTopic;
  const current = std.topics.find(t=>t.id===cur);
  const open = !!store.ui.topicNavOpen;
  row.innerHTML = '';

  const nav = document.createElement('div');
  nav.className = 'topic-nav';
  const head = document.createElement('div');
  head.className = 'topic-nav-head';
  head.innerHTML = '<span class="tn-title">议题导航 <span class="tn-count">'+topics.length+' / '+std.topics.length+'</span></span>'+
    '<span class="tn-current">当前：'+esc(current ? current.name : '')+'</span>';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'tn-toggle';
  toggle.textContent = open ? '收起 ▴' : '展开全部 ▾';
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  toggle.setAttribute('aria-controls', 'topicNavBody');
  toggle.onclick = ()=>{ store.ui.topicNavOpen = !open; save(); renderTopicPills(topics); };
  head.appendChild(toggle);
  nav.appendChild(head);

  const body = document.createElement('div');
  body.className = 'topic-nav-body' + (open ? '' : ' folded');
  body.id = 'topicNavBody';
  const grouped = { E:[], S:[], G:[], 通用:[], other:[] };
  topics.forEach(t=>grouped[topicGroupOf(t.name)].push(t));
  const labels = { E:'E · 环境', S:'S · 社会', G:'G · 治理', 通用:'通用议题', other:'原生议题' };
  ['E','S','G','通用','other'].forEach(k=>{
    const list = grouped[k];
    if(!list.length) return;
    const group = document.createElement('div');
    group.className = 'topic-group';
    group.innerHTML = '<div class="tg-label">'+labels[k]+'<span>'+list.length+'</span></div>';
    const pills = document.createElement('div');
    pills.className = 'tg-pills';
    list.forEach(t=>{
      const p = document.createElement('button');
      const active = t.id===cur;
      p.type = 'button';
      p.className = 'pill' + (active ? ' active' : '');
      p.title = t.name;
      p.setAttribute('aria-label', t.name);
      p.setAttribute('aria-pressed', active ? 'true' : 'false');
      const dg = diagOfTopicName(t.name);
      p.innerHTML = esc(topicDisplayName(t.name)) + (dg&&dg.gaps.length>0?'<span class="dg-badge dg-'+dg.status+'" title="底稿诊断：'+DG_STATUS[dg.status]+' · 缺口 '+dg.gaps.length+' 项">'+dg.gaps.length+'</span>':'') + '<span class="dot '+topicDot(t, activeStd)+'"></span>';
      p.onclick = ()=>{ activeTopic=t.id; renderBody(); };
      pills.appendChild(p);
    });
    group.appendChild(pills);
    body.appendChild(group);
  });
  nav.appendChild(body);
  row.appendChild(nav);
}

/* ---------------- 填报主体 ---------------- */
function renderBody(){
  const desc = document.getElementById('stdDesc');
  const row = document.getElementById('topicRow');
  const list = document.getElementById('itemList');
  const slot = document.getElementById('pgSlot');
  const sel = selectedStds();

  if(sel.length===0){
    desc.textContent = ''; row.innerHTML = ''; slot.innerHTML = '';
    list.innerHTML = '<div class="empty-hint">请先在上方「披露标准」中勾选至少一项——页签将随勾选自动生成</div>';
    return;
  }
  if(inPreview){ renderPreview(sel); return; }
  if(!sel.includes(activeStd)) activeStd = sel[0];

  const std = STANDARDS[activeStd];

  desc.innerHTML = esc(std.name) + ' · ' + esc(std.basis) +
    '<span class="code-lg">编号前缀：M 沪深北指引 · H 港交所 · F 财政部 · I ISSB</span>' +
    '<span class="seg">'+
    '<button data-v="topic" class="'+(viewMode==='topic'?'on':'')+'">按议题区块</button>'+
    '<button data-v="num" class="'+(viewMode==='num'?'on':'')+'">定量批量录入</button>'+
    '<button data-v="txt" class="'+(viewMode==='txt'?'on':'')+'">定性集中撰写</button>'+
    '<button data-v="mix" class="'+(viewMode==='mix'?'on':'')+'">定性/定量</button>'+
    '</span>';
  desc.querySelectorAll('.seg button').forEach(b=>b.onclick=()=>{ viewMode=b.dataset.v; renderBody(); });

  refreshProgress();

  renderDiagBar();

  /* ---- 视图一：按议题区块 ---- */
  if(viewMode==='topic'){
    const topics = (gapsOnly && DIAGNOSIS) ? std.topics.filter(t=>diagGapOfTopicName(t.name)) : std.topics;
    if(!topics.length){
      row.innerHTML=''; list.innerHTML='<div class="empty-hint">当前标准下没有初步诊断识别出缺口的议题</div>'; return;
    }
    if(!activeTopic || !topics.find(t=>t.id===activeTopic)) activeTopic = topics[0].id;
    renderTopicPills(topics);
    const topic = std.topics.find(t=>t.id===activeTopic);
    list.innerHTML = '';
    const dg = diagGapOfTopicName(topic.name);
    if(dg){
      const dp = document.createElement('div');
      dp.className = 'diag-panel';
      dp.innerHTML =
        '<div class="dp-head"><span class="dp-badge dg-'+dg.status+'">'+DG_STATUS[dg.status]+'</span>底稿诊断 · '+esc(dg.name)+'<span class="dp-base">'+esc(DIAGNOSIS.meta.year)+' 年度 · 当前填报</span></div>'+
        '<div class="dp-found"><span class="k">当前结果</span>'+esc(dg.found)+'</div>'+
        '<div class="dp-gaps"><span class="k">需优先补齐</span>'+
          dg.gapNames.map(g=>'<span class="dp-gap">'+esc(g)+'</span>').join('')+
        '</div>';
      list.appendChild(dp);
    }
    if(deptNames().length){
      const db = document.createElement('div');
      db.className = 'dept-batch';
      const codes = topic.items.map(i=>i.code).join(',');
      db.innerHTML = '<span>议题批量归口：</span>'+
        '<select class="select" id="dbTopic">'+deptOptionsHtml('')+'</select>'+
        '<button class="tool-btn" onclick="applyTopicDept(\''+activeStd+'\',\''+codes+'\',\'dbTopic\')">应用到本议题全部 '+topic.items.length+' 项</button>'+
        '<span class="db-note">逐条指标可在卡片底部单独调整；部门在「基本信息 · 部门清单」维护</span>';
      list.appendChild(db);
    }
    let lastG = '';
    topic.items.forEach(it=>{
      if(it.g && it.g!==lastG){
        lastG = it.g;
        const h = document.createElement('div');
        h.className = 'blk-title';
        h.textContent = it.g;
        list.appendChild(h);
      }
      const [tagCls, tagTxt] = typeInfo(it.type);
      const [stCls, stTxt] = statusOf(activeStd, it.code);
      const div = document.createElement('div');
      div.className = 'item';
      div.id = 'item-' + activeStd + '-' + it.code;
      div.innerHTML =
        '<div class="item-head"><span class="code">'+esc(it.code)+'</span>'+cardTitle(it)+
          '<span class="tag '+tagCls+'">'+tagTxt+'</span>'+
          '<span class="st '+stCls+'" data-st="'+activeStd+':'+it.code+'" title="点击切换核对状态（待复核 → 已核对）" onclick="toggleFlag(\''+activeStd+"','"+it.code+'\')" style="cursor:pointer">'+stTxt+'</span>'+
          useTagsHtml(activeStd, it.code)+'</div>'+
        '<div class="req-line"><span class="k">披露要求</span>'+esc(it.req)+'</div>'+
        inputFor(activeStd, it)+
        (it.type!=='text' ? yoyHtml(activeStd, it) : '')+
        metaHtml(it)+
        srcLineHtml(activeStd, it.code);
      list.appendChild(div);
    });
    return;
  }

  /* ---- 视图二：定量批量录入 ---- */
  row.innerHTML = '';
  if(viewMode==='num'){
    let html = '';
    std.topics.forEach((t, ti)=>{
      if(gapsOnly && !diagGapOfTopicName(t.name)) return;
      const nums = t.items.filter(i=>i.type==='num');
      if(!nums.length) return;
      const dg = diagGapOfTopicName(t.name);
      const ck = viewMode+'|'+activeStd+'#'+ti;
      const off = collapsedTopics.has(ck);
      html += '<table class="pv batch"><tr class="blk'+(off?' off':'')+'" onclick="toggleBlkRow(this,\''+ck+'\')"><td colspan="6"><span class="blk-arrow">▾</span>'+esc(t.name)+(dg?'<span class="dg-badge dg-'+dg.status+'">诊断缺口 '+dg.gaps.length+'</span>':'')+'<span class="blk-cnt">'+nums.length+' 项</span>'+deptBatchInline(activeStd, ti, nums)+'</td></tr>';
      nums.forEach(it=>{
        const v = getVal(activeStd, it.code), li = factLink(activeStd, it.code);
        const im = store.itemMeta[vkey(activeStd, it.code)] || {}, em = effectiveItemMeta(activeStd,it.code);
        const uses = RATING_MAP[activeStd+':'+it.code] || [];
        const locked = hasDetails(activeStd,it.code)||(li&&li.active&&!v._factError);
        html += '<tr'+(off?' style="display:none"':'')+'><td class="c-code">'+esc(it.code)+'</td>'+
          '<td>'+(it.name?'<b>'+esc(it.name)+'</b>　':'')+esc(it.req)+(li&&li.active?'<div class="fact-inline">⌘ '+esc(FactEngine.DEF_MAP[li.mapping.factId].name)+'</div>':'')+'</td>'+
          '<td class="c-unit">'+esc(it.unit||'')+'</td>'+
          '<td><input class="input'+(locked?' dt-locked':'')+'" data-in="'+activeStd+':'+it.code+'"'+(locked?' readonly title="由明细或同源数据中心提供；请在按议题区块视图管理引用"':'')+' placeholder="汇总数值" value="'+esc(v.v||'')+'" oninput="onVal(\''+activeStd+"','"+it.code+'\',\'v\',this)"></td>'+
          '<td class="c-use">'+(uses.length?uses.join(' · '):'—')+'</td>'+
          '<td class="c-src"><select class="select" onchange="onSrc(\''+activeStd+"','"+it.code+'\',\'dept\',this)">'+deptOptionsHtml(im.dept||em.dept||'')+'</select>'+
          '<input class="input" placeholder="来源说明" value="'+esc(im.src||em.src||'')+'" oninput="onSrc(\''+activeStd+"','"+it.code+'\',\'src\',this)"></td></tr>';
      });
      html += '</table>';
    });
    list.innerHTML = html || '<div class="empty-hint">该标准下没有纯定量指标</div>';
    return;
  }

  /* ---- 视图三/四：定性 / 定性定量 ---- */
  const want = viewMode==='mix' ? 'mix' : 'text';
  let html = '';
  std.topics.forEach((t, ti)=>{
    if(gapsOnly && !diagGapOfTopicName(t.name)) return;
    const txts = t.items.filter(i=>i.type===want);
    if(!txts.length) return;
    const dg = diagGapOfTopicName(t.name);
    const ck = viewMode+'|'+activeStd+'#'+ti;
    const off = collapsedTopics.has(ck);
    html += '<div class="topic-sec'+(off?' collapsed':'')+'">'+
      '<div class="blk-title tg-hd" onclick="toggleTopicSec(this,\''+ck+'\')"><span class="tg-arrow">▾</span>'+esc(t.name)+(dg?'<span class="dg-badge dg-'+dg.status+'">诊断缺口 '+dg.gaps.length+'</span>':'')+'<span class="blk-cnt">'+txts.length+' 项</span>'+deptBatchInline(activeStd, ti, txts)+'</div>'+
      '<div class="tg-body">';
    txts.forEach(it=>{
      const [tc, tt] = typeInfo(it.type);
      const [stCls, stTxt] = statusOf(activeStd, it.code);
      html += '<div class="item">'+
        '<div class="item-head"><span class="code">'+esc(it.code)+'</span>'+cardTitle(it)+
          '<span class="tag '+tc+'">'+tt+'</span>'+
          '<span class="st '+stCls+'" data-st="'+activeStd+':'+it.code+'" title="点击切换核对状态（待复核 → 已核对）" onclick="toggleFlag(\''+activeStd+"','"+it.code+'\')" style="cursor:pointer">'+stTxt+'</span>'+
          useTagsHtml(activeStd, it.code)+'</div>'+
        '<div class="req-line"><span class="k">披露要求</span>'+esc(it.req)+'</div>'+
        inputFor(activeStd, it)+
        (it.type!=='text' ? yoyHtml(activeStd, it) : '')+
        metaHtml(it)+
        srcLineHtml(activeStd, it.code)+'</div>';
    });
    html += '</div></div>';
  });
  list.innerHTML = html || '<div class="empty-hint">该标准下没有「'+(viewMode==='mix'?'定性/定量':'定性')+'」类指标</div>';
}

/* ---------------- 汇总预览 + 提交前校验 ---------------- */
function missingList(stdKey){
  const out = [];
  STANDARDS[stdKey].topics.forEach(t=>t.items.forEach(it=>{
    if(!isFilled(getVal(stdKey, it.code))) out.push({ code: it.code, name: it.name || String(it.req).slice(0,24) });
  }));
  return out;
}
function yoyAnomalies(){
  const prevY = String(parseInt(store.meta.year) - 1);
  const out = [];
  selectedStds().forEach(k=>STANDARDS[k].topics.forEach(t=>t.items.forEach(it=>{
    if(it.type==='text') return;
    const pv = parseFloat((getVal(k,it.code,prevY).v||'').replace(/,/g,''));
    const cn = parseFloat((getVal(k,it.code).v||'').replace(/,/g,''));
    if(!isNaN(pv) && !isNaN(cn) && pv!==0){
      const d = (cn-pv)/pv*100;
      if(Math.abs(d)>30) out.push({ std:k, code:it.code, name:it.name||'', d:d.toFixed(1) });
    }
  })));
  return out;
}
window.jumpStd = function(k){
  if(!store.stdSel.includes(k)) return;
  activeStd = k; inPreview = false; viewMode = 'topic'; activeTopic = null;
  render(); scrollToFill();
};

function renderPreview(sel){
  document.getElementById('pgSlot').innerHTML = '';
  const desc = document.getElementById('stdDesc');
  const row = document.getElementById('topicRow');
  const list = document.getElementById('itemList');
  desc.textContent = '汇总预览 · 按所选标准统计指标数量与填报完成度（数据按报告年度 + 统计范围归档）';
  row.innerHTML = '';

  let trs = '';
  sel.forEach(k=>{
    const s = STANDARDS[k];
    trs += '<tr><td>'+shortName(k)+'</td><td>'+s.topics.length+'</td><td>'+countItems(s)+'</td><td>'+
      countType(s,'num')+'</td><td>'+countType(s,'text')+'</td><td>'+countType(s,'mix')+'</td><td><b>'+
      countFilled(k)+' / '+countItems(s)+'</b></td></tr>';
  });
  let html = '<table class="pv"><tr><th>披露标准</th><th>议题数</th><th>指标数</th><th>定量</th><th>定性</th><th>定性/定量</th><th>已填报</th></tr>'+trs+'</table>';



  /* 评级准备度（参考映射，可在 data.js 维护） */
  const ratings = selectedRatings();
  if(ratings.length){
    let rtrs = '';
    ratings.forEach(r=>{
      const g = RATING_GAP[r] || { cover:'—', gap:'—' };
      rtrs += '<tr><td><b>'+esc(r)+'</b></td><td>'+esc(g.cover)+'</td><td style="color:#8a8f99">'+esc(g.gap)+'</td></tr>';
    });
    html += '<h3 class="pv-h">评级准备度 <span class="pv-sub">只读校验 · 不产生额外填报任务</span></h3>'+
      '<table class="pv"><tr><th style="width:130px">评级标准</th><th>可复用的已填数据</th><th>缺口与处理方式</th></tr>'+rtrs+'</table>';
  }
  html += '<div class="note" style="margin-top:12px">评级标准不作为填报入口：试点同源指标按口径复用；个别缺口集中在选填的「评级补充信息」池；排放密度、流失率等比率类指标可按已填数据自动计算。</div>';
  list.innerHTML = html;
}

/* ---------------- R1 同源数据中心 ---------------- */
let factRefreshTimer = null;
window.toggleFactCenter = function(){
  const el = document.getElementById('factCenter');
  if(!el) return;
  const show = el.style.display !== 'block';
  el.style.display = show ? 'block' : 'none';
  if(show) renderFactCenter();
};
window.onFact = function(factId, field, el){
  const f = FactEngine.fact(store, factId, store.meta.year);
  f[field] = el.value;
  save();
  clearTimeout(factRefreshTimer);
  factRefreshTimer = setTimeout(()=>{ renderBody(); }, 300);
};
function renderFactCenter(){
  const box = document.getElementById('factCenter');
  if(!box || box.style.display!=='block' || typeof FactEngine==='undefined') return;
  FactEngine.migrate(store, store.meta.year);
  const yd = yearData();
  const conflicts = (yd.factConflicts||[]).map(c=>'<div class="fact-conflict"><b>⚠ '+esc(FactEngine.DEF_MAP[c.factId].name)+' 存在既有不同值，未自动合并：</b>'+
    c.values.map(v=>esc(v.key+' = '+v.value)).join('；')+'。请人工核对后在源事实中确定唯一值，再逐项处理引用。</div>').join('');
  const cards = FactEngine.DEFS.map(d=>{
    const f = FactEngine.fact(store,d.id,store.meta.year);
    const links = FactEngine.mappingsFor(d.id).map(l=>{
      const it = findItem(l.std,l.code) || {}, li = factLink(l.std,l.code);
      const state = li.active ? (l.mode==='pending'?'已确认引用':'引用中') : li.detached ? '已脱离' : l.mode==='pending' ? '待确认' : '保留独立值';
      return '<div class="fact-map-row"><span><b>'+esc(l.std+':'+l.code)+'</b> '+esc(it.name||'')+'</span>'+
        '<span class="fact-mode '+l.mode+'">'+(l.mode==='exact'?'精确复用':'待确认')+' · '+state+'</span>'+
        (!li.active?'<button class="tool-btn" onclick="confirmFactLink(\''+l.std+"','"+l.code+'\');renderFactCenter()">引用</button>':'<button class="tool-btn" onclick="detachFact(\''+l.std+"','"+l.code+'\');renderFactCenter()">脱离</button>')+'</div>';
    }).join('');
    return '<article class="fact-card" data-fact="'+d.id+'">'+
      '<div class="fact-card-head"><div><h3>'+esc(d.name)+'</h3><p>'+esc(d.basis)+'</p></div><span class="fact-count">'+FactEngine.mappingsFor(d.id).length+' 个链接</span></div>'+
      '<div class="fact-grid">'+
      '<label>汇总数值<input class="input" value="'+esc(f.v||'')+'" oninput="onFact(\''+d.id+'\',\'v\',this)"></label>'+
      '<label>单位<input class="input" value="'+esc(f.unit||'')+'" oninput="onFact(\''+d.id+'\',\'unit\',this)"></label>'+
      '<label class="wide">统计范围<input class="input" value="'+esc(f.scope||'')+'" placeholder="默认沿用基本信息，可按源事实细化" oninput="onFact(\''+d.id+'\',\'scope\',this)"></label>'+
      '<label class="wide">核算边界<textarea class="ta" oninput="onFact(\''+d.id+'\',\'boundary\',this)">'+esc(f.boundary||'')+'</textarea></label>'+
      '<label class="wide">换算过程<textarea class="ta" placeholder="例：外购电 kWh × 折标系数 ÷ 1000；无换算则注明原始披露值" oninput="onFact(\''+d.id+'\',\'conversion\',this)">'+esc(f.conversion||'')+'</textarea></label>'+
      '<label class="wide">证据来源<input class="input" value="'+esc(f.source||'')+'" placeholder="报告、台账、财务系统或部门汇总表" oninput="onFact(\''+d.id+'\',\'source\',this)"></label>'+
      '</div><details class="fact-links"><summary>查看标准引用与口径确认</summary>'+links+'</details></article>';
  }).join('');
  box.innerHTML = '<div class="fact-head"><div><h2>同源数据中心 <span>13 个源事实 · 28 个试点链接</span></h2>'+
    '<p>一次采集，多标准引用。数值与文字分开；单位不一致不自动带值；复用值默认待复核，不能自动变成“已核对”。</p></div>'+
    '<button class="tool-btn" onclick="toggleFactCenter()">收起</button></div>'+conflicts+
    '<div class="fact-legend"><span><i class="exact"></i>精确复用：口径一致</span><span><i class="pending"></i>待确认：须人工确认</span><span>当前年度：'+esc(store.meta.year)+'</span></div>'+cards;
}

function render(){ renderTabs(); renderBody(); updateBackupHint(); renderFactCenter(); }

/* ---------------- 基本信息绑定 ---------------- */
const META_FIELDS = ['year','scope','company','gics','stockName','stockCode','biz'];
function bindMeta(){
  // 年度选项：近 5 年
  const ySel = document.getElementById('f_year');
  const cy = new Date().getFullYear();
  ySel.innerHTML = '';
  for(let y=cy+1; y>=cy-4; y--){
    const o = document.createElement('option');
    o.value = String(y); o.textContent = y + ' 年度';
    ySel.appendChild(o);
  }
  META_FIELDS.forEach(f=>{
    const el = document.getElementById('f_'+f);
    if(!el) return;
    el.value = store.meta[f] || (f==='year' ? String(cy) : '');
    el.addEventListener(f==='year'||f==='gics' ? 'change' : 'input', ()=>{
      store.meta[f] = el.value;
      save();
      if(f==='year'){ activeTopic = null; render(); }
    });
  });
  ['listed','ex','size','mkt','db'].forEach(name=>{
    document.querySelectorAll('input[name="'+name+'"]').forEach(r=>{
      r.checked = (store.meta[name] === r.value);
      r.addEventListener('change', ()=>{ store.meta[name] = r.value; save(); });
    });
  });
}

/* ---------------- 办公地点 ---------------- */
function renderOffices(){
  const tb = document.getElementById('officeBody');
  tb.innerHTML = '';
  store.offices.forEach((o, i)=>{
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td><input class="input" value="'+esc(o.place)+'" oninput="onOffice('+i+',\'place\',this.value)"></td>'+
      '<td><input class="input" value="'+esc(o.area)+'" oninput="onOffice('+i+',\'area\',this.value)"></td>'+
      '<td><input class="input" value="'+esc(o.people)+'" oninput="onOffice('+i+',\'people\',this.value)"></td>'+
      '<td><input class="input" value="'+esc(o.note||'')+'" placeholder="备注" oninput="onOffice('+i+',\'note\',this.value)"></td>'+
      '<td><button class="tool-btn" onclick="delOffice('+i+')">删除</button></td>';
    tb.appendChild(tr);
  });
}
window.onOffice = function(i, field, val){ store.offices[i][field] = val; save(); };
window.delOffice = function(i){ store.offices.splice(i,1); save(); renderOffices(); };
document.getElementById('btnAddOffice').addEventListener('click', ()=>{
  store.offices.push({ place:'', area:'', people:'', note:'' });
  save(); renderOffices();
  document.getElementById('officeBox').open = true;
});

/* ---------------- 部门清单（指标归口用） ---------------- */
function renderDepts(){
  const tb = document.getElementById('deptBody');
  if(!tb) return;
  tb.innerHTML = '';
  (store.depts||[]).forEach((d, i)=>{
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td><input class="input" value="'+esc(d.name)+'" placeholder="例：人力资源部" oninput="onDept('+i+',\'name\',this.value)"></td>'+
      '<td><input class="input" value="'+esc(d.contact||'')+'" placeholder="选填" oninput="onDept('+i+',\'contact\',this.value)"></td>'+
      '<td><input class="input" value="'+esc(d.note||'')+'" placeholder="备注" oninput="onDept('+i+',\'note\',this.value)"></td>'+
      '<td><button class="tool-btn" onclick="delDept('+i+')">删除</button></td>';
    tb.appendChild(tr);
  });
}
window.onDept = function(i, field, val){
  const old = store.depts[i][field];
  store.depts[i][field] = val;
  // 部门改名时同步更新指标归口，避免悬空引用
  if(field==='name' && old && old!==val){
    Object.keys(store.itemMeta).forEach(k=>{ if(store.itemMeta[k].dept===old) store.itemMeta[k].dept = val; });
    renderBody();
  }
  save();
};
window.delDept = function(i){
  const name = store.depts[i].name;
  if(name && !confirm('删除部门「'+name+'」？已归口到该部门的指标将变为未指定。')) return;
  store.depts.splice(i,1);
  if(name) Object.keys(store.itemMeta).forEach(k=>{ if(store.itemMeta[k].dept===name) store.itemMeta[k].dept = ''; });
  save(); renderDepts(); renderBody();
};
document.getElementById('btnAddDept').addEventListener('click', ()=>{
  store.depts.push({ name:'', contact:'', note:'' });
  save(); renderDepts();
  document.getElementById('deptBox').open = true;
});

/* ---------------- 披露标准 / 评级勾选 ---------------- */
/* 标准选择采用「保存门闸」：改动勾选只标记为待保存，
   点击「保存选择」后才写入 store 并重生成填报区 */
function pendingStds(){
  return STD_ORDER.filter(k=>{
    const cb = document.querySelector('#stdChecks input[value="'+k+'"]');
    return cb && cb.checked;
  });
}
function renderStdGate(){
  const gate = document.getElementById('stdGate');
  const zone = document.querySelector('.tabzone');
  if(!gate || !zone) return;
  const pend = pendingStds();
  const saved = STD_ORDER.filter(k=>store.stdSel.includes(k));
  const dirty = pend.join(',') !== saved.join(',');
  const locked = dirty || saved.length===0;
  gate.style.display = locked ? 'flex' : 'none';
  gate.querySelector('.sg-txt').textContent = saved.length===0
    ? '尚未保存披露标准：勾选后点击「保存选择」，填报区才会生成指标页签'
    : '披露标准已修改：点击「保存选择」后，填报区将按新标准重新生成';
  zone.classList.toggle('locked', locked);
}
window.saveStdSel = function(){
  const pend = pendingStds();
  if(!pend.length){ alert('请至少勾选一项披露标准'); return; }
  store.stdSel = pend;
  save();
  if(!pend.includes(activeStd)) activeStd = pend[0];
  activeTopic = null;
  renderStdGate();
  render();
  scrollToFill();
};
function bindChecks(){
  document.querySelectorAll('#stdChecks input').forEach(cb=>{
    cb.checked = store.stdSel.includes(cb.value);
    cb.closest('.std-check').classList.toggle('on', cb.checked);
    cb.addEventListener('change', ()=>{
      cb.closest('.std-check').classList.toggle('on', cb.checked);
      renderStdGate();   // 只提示保存，不立即改 store / 不重渲染
    });
  });
  document.querySelectorAll('#optRatings input').forEach(cb=>{
    cb.checked = store.ratingSel.includes(cb.value);
    cb.addEventListener('change', ()=>{
      if(cb.checked){ if(!store.ratingSel.includes(cb.value)) store.ratingSel.push(cb.value); }
      else{ store.ratingSel = store.ratingSel.filter(r=>r!==cb.value); }
      save();
      renderBody();
    });
  });
}

/* ---------------- Excel 导出 / 导入 ---------------- */
const XLSX_HEADERS = ['标准','编号','维度/议题','一级指标','二级指标','指标名称','性质','单位','披露要求','定量值','定性内容','数据方式','源事实','统计范围','核算边界','换算过程','有效来源'];

window.exportExcel = function(){
  if(typeof XLSX === 'undefined'){ alert('Excel 组件未加载：请确认 vendor/xlsx.full.min.js 存在'); return; }
  const sel = selectedStds();
  if(!sel.length){ alert('请先勾选至少一项披露标准'); return; }
  const m = store.meta;
  const wb = XLSX.utils.book_new();
  const info = [['字段','值'],['公司全称',m.company||''],['报告年度',m.year||''],['统计范围',m.scope||''],
    ['GICS行业',m.gics||''],['股票简称',m.stockName||''],['股票代码',m.stockCode||''],['主营业务',m.biz||'']];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), '基本信息');
  sel.forEach(k=>{
    const rows = [XLSX_HEADERS];
    STANDARDS[k].topics.forEach(t=>t.items.forEach(it=>{
      const v = getVal(k, it.code), em = effectiveItemMeta(k,it.code);
      rows.push([shortName(k), it.code, t.name, it.g||'', it.lv2||'', it.name||'',
        typeInfo(it.type)[1], it.unit||'', it.req||'', numOr(v.v), v.t||'',
        v._factId?'同源引用':'本指标填报',v._factName||'',v._factScope||'',v._factBoundary||'',v._factConversion||'',em.src||'']);
    }));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:14},{wch:8},{wch:18},{wch:14},{wch:14},{wch:26},{wch:10},{wch:12},{wch:50},{wch:14},{wch:40},{wch:12},{wch:26},{wch:30},{wch:40},{wch:40},{wch:34}];
    XLSX.utils.book_append_sheet(wb, ws, shortName(k).replace(/[\\\/\?\*\[\]]/g,'').slice(0,28));
  });
  touchExport();
  XLSX.writeFile(wb, 'ESG填报_' + (m.company||'未命名') + '_' + (m.year||'') + '.xlsx');
};

/* 导入核心（可测试）：兼容两种导出格式
   格式一「填报底稿」：列 = 标准/编号/…/定量值/定性内容
   格式二「收资清单」：列 = 标准/编号/…/本期填报/来源说明（按指标性质自动判读定量/定性）
   与现有值冲突的行不覆盖，返回 conflicts 交由调用方确认 */
function importWb(wb){
  let n = 0;
  const conflicts = [];
  wb.SheetNames.forEach(sn=>{
    if(sn==='基本信息') return;
    XLSX.utils.sheet_to_json(wb.Sheets[sn]).forEach(r=>{
      const code = String(r['编号']||'').trim();
      const std = stdByName(String(r['标准']||'').trim()) || stdByName(code);
      if(!std || !code) return;
      const it = findItem(std, code);
      if(!it) return;
      const k = vkey(std, code), yd = yearData();
      const writes = [];
      if(('定量值' in r) || ('定性内容' in r)){
        const qv = r['定量值'], qt = r['定性内容'];
        if(qv!==undefined && String(qv).trim()!=='') writes.push(['v', String(qv).trim()]);
        if(qt!==undefined && String(qt).trim()!=='') writes.push(['t', String(qt).trim()]);
      }else if('本期填报' in r){
        const cell = r['本期填报'];
        if(cell!==undefined && String(cell).trim()!==''){
          const s = String(cell).trim();
          if(it.type==='num') writes.push(['v', s]);
          else if(it.type==='text') writes.push(['t', s]);
          else writes.push([/^-?[\d,.]+%?$/.test(s) ? 'v' : 't', s]);   // 定性/定量：数值入定量，否则入定性
        }
      }
      writes.forEach(([field, txt])=>{
        const li = factLink(std, code), current = getVal(std, code);
        if(li && li.active && String(current[field]||'').trim()!==txt){
          FactEngine.setLink(store, std, code, store.meta.year, 'detach');
        }
        if(!yd.values[k]) yd.values[k] = {};
        const old = yd.values[k][field];
        if(old && String(old).trim() && String(old).trim()!==txt){
          conflicts.push({ std: std, code: code, field: field, old: String(old).trim(), val: txt, sheet: sn });
        }else if(String(old||'').trim()!==txt){
          yd.values[k][field] = txt; n++;
        }
      });
      // 收资清单的「来源说明」→ 证据来源（仅在工具内为空时补，不覆盖人工填写）
      const src = String(r['来源说明']||'').trim();
      if(('本期填报' in r) && src){
        const im = itemMeta(std, code);
        if(!(im.src||'').trim()) im.src = src;
      }
    });
  });
  save();
  return { n: n, conflicts: conflicts };
}
function applyConflicts(conflicts){
  const yd = yearData();
  conflicts.forEach(c=>{ yd.values[vkey(c.std, c.code)][c.field] = c.val; });
  save();
}
window.importExcel = function(input){
  const f = input.files[0];
  if(!f) return;
  if(typeof XLSX === 'undefined'){ alert('Excel 组件未加载'); input.value=''; return; }
  const rd = new FileReader();
  rd.onload = e=>{
    try{
      const wb = XLSX.read(e.target.result, { type:'array' });
      const res = importWb(wb);
      render();
      const msg = '导入完成：写入 ' + res.n + ' 个数据点（归属 ' + (store.meta.year||'') + ' 年度）';
      if(res.conflicts.length){
        const lines = res.conflicts.slice(0,15).map(c=>
          c.std+':'+c.code+'（'+(c.field==='v'?'定量':'定性')+'）：现有「'+c.old.slice(0,20)+'」≠ 导入「'+c.val.slice(0,20)+'」');
        if(confirm(msg + '\n\n检测到 ' + res.conflicts.length + ' 处与现有值冲突（暂未覆盖）：\n' + lines.join('\n') +
          (res.conflicts.length>15 ? '\n… 等共 '+res.conflicts.length+' 处' : '') +
          '\n\n点「确定」= 用导入值覆盖这些冲突；点「取消」= 保留现有值')){
          applyConflicts(res.conflicts);
          render();
          alert('已用导入值覆盖 ' + res.conflicts.length + ' 处冲突');
        }
      }else{
        alert(msg);
      }
    }catch(err){ alert('导入失败：' + err.message); }
    input.value = '';
  };
  rd.readAsArrayBuffer(f);
};

/* ---------------- ESG 数据表导出（含部门归口） ----------------
   一、按标准各一张「XX数据表」：定量口径（议题/编号/指标/单位/本期/上期/同比/部门/来源），供披露底稿
   二、按部门各一张「收资-XX」：全部指标（含定性），用于分发给各部门收集数据 */
window.exportDataTable = function(){
  if(typeof XLSX === 'undefined'){ alert('Excel 组件未加载：请确认 vendor/xlsx.full.min.js 存在'); return; }
  const sel = selectedStds();
  if(!sel.length){ alert('请先勾选至少一项披露标准'); return; }
  const m = store.meta;
  const prevY = String(parseInt(m.year) - 1);
  const wb = XLSX.utils.book_new();
  const safeName = s=>String(s).replace(/[\\\/\?\*\[\]:]/g,'').slice(0,28);

  sel.forEach(k=>{
    const rows = [['议题','编号','指标名称','单位','本期值','上期值','同比%','责任部门','来源说明','状态','明细构成','数据方式','源事实','统计范围','核算边界','换算过程']];
    STANDARDS[k].topics.forEach(t=>t.items.forEach(it=>{
      if(it.type==='text') return;
      const v = getVal(k, it.code), pv = getVal(k, it.code, prevY);
      const im = effectiveItemMeta(k,it.code);
      let yoy = '';
      const pn = parseFloat((pv.v||'').replace(/,/g,'')), cn = parseFloat((v.v||'').replace(/,/g,''));
      if(!isNaN(pn) && !isNaN(cn) && pn!==0) yoy = +((cn-pn)/pn*100).toFixed(1);
      const dts = detailRows(k, it.code) || [];
      const dtTxt = dts.length ? dts.map(d=>(d.name||'未命名子项')+': '+(d.val||'')).join('；') : '';
      rows.push([t.name, it.code, it.name||'', it.unit||'', numOr(v.v), numOr(pv.v), yoy, im.dept||'', im.src||'', statusOf(k, it.code)[1], dtTxt,
        v._factId?'同源引用':'本指标填报',v._factName||'',v._factScope||'',v._factBoundary||'',v._factConversion||'']);
    }));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:16},{wch:8},{wch:24},{wch:12},{wch:14},{wch:14},{wch:8},{wch:14},{wch:34},{wch:8},{wch:40},{wch:12},{wch:26},{wch:30},{wch:40},{wch:40}];
    XLSX.utils.book_append_sheet(wb, ws, safeName(shortName(k)+'数据表'));
  });

  const byDept = {};
  sel.forEach(k=>STANDARDS[k].topics.forEach(t=>t.items.forEach(it=>{
    const im = effectiveItemMeta(k,it.code);
    const d = (im.dept||'').trim() || '未指定部门';
    if(!byDept[d]) byDept[d] = [];
    const v = getVal(k, it.code), pv = getVal(k, it.code, prevY);
    byDept[d].push([shortName(k), t.name, it.code, it.name||'', typeInfo(it.type)[1], it.unit||'',
      it.req||'', pv.v||pv.t||'', v.v||v.t||'', im.src||'']);
  })));
  Object.keys(byDept).sort((a,b)=> a==='未指定部门'?1 : b==='未指定部门'?-1 : a.localeCompare(b,'zh')).forEach(d=>{
    const rows = [['标准','议题','编号','指标名称','性质','单位','披露要求','上期参考','本期填报','来源说明']].concat(byDept[d]);
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:14},{wch:16},{wch:8},{wch:22},{wch:10},{wch:10},{wch:46},{wch:16},{wch:16},{wch:30}];
    XLSX.utils.book_append_sheet(wb, ws, safeName('收资-'+d));
  });

  touchExport();
  XLSX.writeFile(wb, 'ESG数据表_' + (m.company||'未命名') + '_' + (m.year||'') + '.xlsx');
};

/* ---------------- E1：披露底稿 Word 导出（封面 + 目录 + 正文） ---------------- */
window.exportWord = async function(){
  if(typeof docx === 'undefined'){ alert('Word 组件未加载：请确认 vendor/docx.umd.js 存在'); return; }
  const sel = selectedStds();
  if(!sel.length){ alert('请先勾选至少一项披露标准'); return; }
  const m = store.meta;
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, TableOfContents, PageBreak } = docx;
  const H = (text, lv)=>new Paragraph({ heading: lv, spacing:{ before:240, after:120 },
    children:[new TextRun({ text:text, font:'黑体' })] });
  const P = (label, text)=>new Paragraph({ spacing:{ after:80 }, children:[
    new TextRun({ text:label, bold:true }), new TextRun(String(text||'')) ] });
  const coverLine = text=>new Paragraph({ alignment:AlignmentType.CENTER, spacing:{ after:160 },
    children:[new TextRun({ text:text, size:28, font:'宋体' })] });
  const body = [];

  /* 封面 */
  body.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{ before:2800, after:400 },
    children:[new TextRun({ text:'ESG 披露底稿', bold:true, size:56, font:'黑体' })] }));
  body.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{ after:1200 },
    children:[new TextRun({ text:sel.map(shortName).join(' · '), size:24, color:'666666', font:'宋体' })] }));
  [m.company||'（未填写公司全称）',
   (m.year||'') + ' 年度报告',
   '统计范围：' + (m.scope||'（未填写）'),
   m.stockCode ? '股票代码：' + m.stockCode : '',
   '编制日期：' + new Date().toISOString().slice(0,10)
  ].filter(Boolean).forEach(t=>body.push(coverLine(t)));
  body.push(new Paragraph({ children:[new PageBreak()] }));

  /* 目录（打开 Word 后按提示更新域即可刷新页码） */
  body.push(new TableOfContents('目录', { hyperlink:true }));
  body.push(new Paragraph({ children:[new PageBreak()] }));

  /* 正文：标准 → 议题 → 指标 */
  sel.forEach(k=>{
    body.push(H(shortName(k), HeadingLevel.HEADING_1));
    STANDARDS[k].topics.forEach(t=>{
      body.push(H(t.name, HeadingLevel.HEADING_2));
      t.items.forEach(it=>{
        const v = getVal(k, it.code), im = effectiveItemMeta(k,it.code);
        const filled = isFilled(v), st = statusOf(k, it.code)[1];
        body.push(H(it.code + (it.name ? ' ' + it.name : ''), HeadingLevel.HEADING_3));
        body.push(P('披露要求：', it.req));
        if(!filled){
          body.push(P('填报内容：', '（未填报）'));
        }else if(it.type==='text'){
          body.push(P('填报内容：', v.t));
        }else{
          if(v.v) body.push(P('定量值：', fmtNum(v.v) + (it.unit ? ' ' + it.unit : '')));
          if(v.t) body.push(P('定性内容：', v.t));
          const dts = detailRows(k, it.code) || [];
          if(dts.length){
            body.push(P('明细台账：', 'Σ 自动汇总 ' + fmtNum(detailSum(k, it.code)) + (it.unit ? ' ' + it.unit : '')));
            dts.forEach(d=>body.push(new Paragraph({ spacing:{ after:40 }, indent:{ left:420 },
              children:[new TextRun('· ' + (d.name||'未命名子项') + '：' + (d.val||'') + (d.unit ? ' ' + d.unit : '') + (d.note ? '（' + d.note + '）' : ''))] })));
          }
        }
        if(v._factId){
          body.push(P('同源引用：', v._factName + ' ｜ 统计范围：' + (v._factScope||'未注明')));
          body.push(P('核算边界：', v._factBoundary||'未注明'));
          body.push(P('换算过程：', v._factConversion||'无额外换算／未注明'));
        }
        body.push(P('归口 / 来源 / 状态：',
          (im.dept||'未指定部门') + ' ｜ ' + (im.src||'未注明来源') + ' ｜ ' + st));
      });
    });
  });

  const doc = new Document({
    features: { updateFields: true },
    styles: { default: { document: { run: { font:'宋体', size:21 } } } },
    sections: [{ children: body }]
  });
  const blob = await Packer.toBlob(doc);
  downloadBlob(blob, 'ESG披露底稿_' + (m.company||'未命名') + '_' + (m.year||'') + '.docx');
  touchExport();
};
function downloadBlob(blob, filename){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 5000);
}

/* ---------------- 完整项目备份：只有 JSON 能恢复全部工作状态 ---------------- */
function touchExport(){
  store.ui = store.ui || {};
  store.ui.lastExport = Date.now();
  save();
}
function touchBackup(){
  store.ui = store.ui || {};
  store.ui.lastBackup = Date.now();
  save(); updateBackupHint();
}
window.exportProject = function(){
  touchBackup();
  const payload = { product:'ESG-disclosure', schemaVersion:2, exportedAt:new Date().toISOString(), store:store };
  downloadBlob(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),
    'ESG完整项目_'+(store.meta.company||'未命名')+'_'+(store.meta.year||'')+'.json');
};
window.restoreProject = function(input){
  const f = input.files && input.files[0]; if(!f) return;
  const rd = new FileReader();
  rd.onload = e=>{
    try{
      const parsed = JSON.parse(e.target.result);
      const restored = parsed.store || parsed;
      if(!restored || typeof restored!=='object' || !restored.meta || !restored.years || !Array.isArray(restored.stdSel)){
        throw new Error('不是有效的 ESG 完整项目备份');
      }
      if(parsed.schemaVersion && Number(parsed.schemaVersion)>2) throw new Error('备份版本高于当前工具，请先升级工具');
      if(!confirm('恢复将替换当前浏览器中的整个项目，包括各年度数值、明细、核对状态、诊断复核和设置。建议先导出当前项目备份。是否继续？')) return;
      restored.schemaVersion = 2;
      localStorage.setItem(LS_KEY, JSON.stringify(restored));
      alert('完整项目已恢复，页面将重新载入。');
      location.reload();
    }catch(err){ alert('恢复失败：'+err.message); }
    finally{ input.value=''; }
  };
  rd.readAsText(f,'utf-8');
};
function updateBackupHint(){
  const el = document.getElementById('backupHint');
  if(!el) return;
  const ts = store.ui && store.ui.lastBackup;
  if(!ts){
    el.textContent = '尚未完整备份 · Excel／Word 不等于项目备份';
    el.className = 'backup-hint stale';
    return;
  }
  const days = Math.floor((Date.now() - ts) / 86400000);
  const d = new Date(ts);
  const label = '完整备份 ' + (d.getMonth()+1) + '月' + d.getDate() + '日';
  if(days >= 7){
    el.textContent = label + ' · 已 ' + days + ' 天未备份';
    el.className = 'backup-hint stale';
  }else{
    el.textContent = label;
    el.className = 'backup-hint';
  }
}

document.getElementById('btnExport').addEventListener('click', exportExcel);
document.getElementById('btnExportData').addEventListener('click', exportDataTable);
document.getElementById('btnExportWord').addEventListener('click', exportWord);
document.getElementById('btnBackup').addEventListener('click', exportProject);
document.getElementById('btnRestore').addEventListener('click', ()=>document.getElementById('restoreInput').click());
document.getElementById('restoreInput').addEventListener('change', function(){ restoreProject(this); });
document.getElementById('btnFactCenter').addEventListener('click', toggleFactCenter);
document.getElementById('btnImport').addEventListener('click', ()=>document.getElementById('fileInput').click());
document.getElementById('fileInput').addEventListener('change', function(){ importExcel(this); });
document.getElementById('btnDeptDash').addEventListener('click', toggleDeptDash);
// 导出菜单：点选项后自动收起
document.querySelectorAll('#exportMenu .em-list button').forEach(b=>
  b.addEventListener('click', ()=>{ document.getElementById('exportMenu').open = false; }));

/* ---------------- 基本信息折叠 ---------------- */
function applyMetaFold(){
  const card = document.getElementById('metaCard');
  const btn = document.getElementById('btnMetaFold');
  const sum = document.getElementById('metaSummary');
  if(!card || !btn) return;
  const folded = !!store.ui.metaFold;
  card.classList.toggle('folded', folded);
  btn.textContent = folded ? '展开 ▾' : '收起 ▴';
  if(sum) sum.textContent = folded
    ? [store.meta.company, store.meta.year ? store.meta.year+' 年度' : '', (store.stdSel||[]).map(shortName).join(' · ')].filter(Boolean).join('　')
    : '';
}
document.getElementById('btnMetaFold').addEventListener('click', ()=>{
  store.ui.metaFold = !store.ui.metaFold;
  save(); applyMetaFold();
});

/* ---------------- 初始化 ---------------- */
bindMeta();
// 已填公司全称的项目，默认收起基本信息区（可随时展开）
if(store.meta.company && store.ui.metaFold===undefined) store.ui.metaFold = true;
applyMetaFold();
renderOffices();
renderDepts();
bindChecks();
const deepParams = new URLSearchParams(location.search);
const deepStd = deepParams.get('std') || '';
const deepCode = deepParams.get('code') || '';
activeStd = (deepStd && store.stdSel.includes(deepStd))
  ? deepStd
  : (STD_ORDER.find(k=>store.stdSel.includes(k)) || null);
if(deepCode && STANDARDS[deepStd]){
  const targetTopic = STANDARDS[deepStd].topics.find(t=>t.items.some(it=>it.code===deepCode));
  if(targetTopic){ activeTopic = targetTopic.id; viewMode = 'topic'; }
}
if(deepParams.get('gaps')==='1') gapsOnly = true;
renderStdGate();
render();
if(deepCode){
  setTimeout(()=>{
    const target = document.getElementById('item-' + deepStd + '-' + deepCode);
    if(target){
      target.scrollIntoView({ behavior:'smooth', block:'center' });
      target.classList.add('diag-focus');
      setTimeout(()=>target.classList.remove('diag-focus'), 2600);
    }
  }, 120);
}
