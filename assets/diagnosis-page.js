/* 披露诊断工作台：与填报页共享 DiagnosisEngine 和 localStorage 项目数据。 */
const store = loadStore();
const state = { std:null, topic:'all', status:'all', query:'', gapsOnly:false, limit:50 };
let DIAGNOSIS = null;
let toastTimer = null;

function esc(s){ return String(s===undefined || s===null ? '' : s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function loadStore(){
  try{
    const s = JSON.parse(localStorage.getItem('esgTool.v1') || '{}');
    if(!s || !s.meta) return { meta:{}, stdSel:[], years:{}, checked:{}, itemMeta:{}, diagnosis:{items:{}}, ui:{} };
    if(!s.diagnosis) s.diagnosis = {items:{}};
    if(!s.diagnosis.items) s.diagnosis.items = {};
    if(!s.ui) s.ui = {};
    return s;
  }catch(e){ return { meta:{}, stdSel:[], years:{}, checked:{}, itemMeta:{}, diagnosis:{items:{}}, ui:{} }; }
}
function saveStore(){ localStorage.setItem('esgTool.v1', JSON.stringify(store)); }
function rebuild(){
  DIAGNOSIS = DiagnosisEngine.build(store, STANDARDS, store.stdSel || []);
  if(!state.std || !DiagnosisEngine.findStandard(DIAGNOSIS,state.std)) state.std = DIAGNOSIS.standards[0] && DIAGNOSIS.standards[0].key || null;
}
function rateText(a){ return a.publishable ? a.rate + '%' : '暂缓'; }
function statusBadge(s){
  const map = {full:'已完整披露',part:'部分披露',none:'未披露',pending:'适用性待确认',na:'不适用'};
  return '<span class="topic-status '+s+'">'+map[s]+'</span>';
}
function notify(msg){
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(()=>el.classList.remove('show'),2400);
}
function renderAll(){
  document.getElementById('projectMeta').textContent = [store.meta.company || '未命名项目', store.meta.year ? store.meta.year+' 年度' : '未填年度', '统计范围：'+(DIAGNOSIS.overall.instances || 0)+' 个标准指标实例'].join(' · ');
  renderStandards(); renderTopics(); renderFilterOptions(); renderRows();
}
function renderStandards(){
  const host = document.getElementById('standardSummary');
  if(!DIAGNOSIS.standards.length){ host.innerHTML = '<div class="empty-hint">尚未选择披露标准，请先返回填报页完成设置。</div>'; return; }
  host.innerHTML = DIAGNOSIS.standards.map(s=>`
    <button type="button" class="std-summary ${state.std===s.key?'active':''}" data-std="${esc(s.key)}">
      <div class="ss-name">${esc(s.name)}</div>
      <div class="ss-rate">${rateText(s)} <small>${s.publishable?'工作底稿披露率':'存在待确认项'}</small></div>
      <div class="ss-counts">适用 ${s.applicable} · 完整 ${s.full} · 部分 ${s.part} · 未披露 ${s.none}</div>
      <div class="ss-flags">待确认 ${s.pending} · 不适用 ${s.na} · 折算 ${s.score}/${s.applicable}</div>
    </button>`).join('');
  host.querySelectorAll('[data-std]').forEach(b=>b.onclick=()=>{
    state.std=b.dataset.std; state.topic='all'; state.limit=50; renderAll();
    document.getElementById('topicGrid').scrollIntoView({behavior:'smooth',block:'start'});
  });
  const o = DIAGNOSIS.overall;
  document.getElementById('scopeNote').textContent = `跨标准仅列工作量：${o.instances} 个指标实例，适用 ${o.applicable}，完整 ${o.full}，部分 ${o.part}，未披露 ${o.none}，待确认 ${o.pending}，不适用 ${o.na}。完整=1、部分=0.5、未披露=0；不适用与待确认均不进入分母。`;
}
function currentStandard(){ return DiagnosisEngine.findStandard(DIAGNOSIS,state.std); }
function renderTopics(){
  const s = currentStandard(), host = document.getElementById('topicGrid');
  document.getElementById('topicHeading').textContent = s ? s.name+' · '+s.topics.length+' 个原生议题' : '';
  if(!s){ host.innerHTML=''; return; }
  host.innerHTML = s.topics.map(t=>`
    <article class="topic-card">
      <div class="topic-head"><h3>${esc(t.name)}</h3>${statusBadge(t.status)}</div>
      <div class="topic-counts">适用 ${t.applicable}/${t.total} · 完整 ${t.full} · 部分 ${t.part} · 未披露 ${t.none} · 待确认 ${t.pending} · 不适用 ${t.na}</div>
      <div class="topic-found"><b>完整项：</b>${esc(t.found)}</div>
      ${t.gaps.length ? `<div class="topic-gaps">${t.gaps.slice(0,4).map(r=>`<button type="button" class="gap-link" data-code="${esc(r.code)}">${esc(r.code)} · ${esc(r.missing || DiagnosisEngine.STATUS[r.status])}</button>`).join('')}${t.gaps.length>4?`<button type="button" class="gap-link" data-topic="${esc(t.id)}">另 ${t.gaps.length-4} 项</button>`:''}</div>` : '<div class="no-gap">无完整披露缺口</div>'}
    </article>`).join('');
  host.querySelectorAll('[data-code]').forEach(b=>b.onclick=()=>jumpToItem(state.std,b.dataset.code));
  host.querySelectorAll('[data-topic]').forEach(b=>b.onclick=()=>{
    state.topic=b.dataset.topic; state.gapsOnly=true; state.limit=50; renderFilterOptions(); renderRows();
    document.querySelector('.detail-card').scrollIntoView({behavior:'smooth'});
  });
}
function renderFilterOptions(){
  const std = document.getElementById('filterStd');
  std.innerHTML = DIAGNOSIS.standards.map(s=>`<option value="${esc(s.key)}">${esc(s.name)}</option>`).join('');
  std.value = state.std || '';
  const topic = document.getElementById('filterTopic');
  const s = currentStandard();
  topic.innerHTML = '<option value="all">全部议题</option>'+(s?s.topics:[]).map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  topic.value = state.topic;
  document.getElementById('filterStatus').value = state.status;
  document.getElementById('filterQuery').value = state.query;
  document.getElementById('filterGaps').checked = state.gapsOnly;
}
function filteredRows(){
  const s = currentStandard(); if(!s) return [];
  const q = state.query.toLowerCase();
  return s.rows.filter(r=>{
    if(state.topic!=='all' && r.topic!==state.topic) return false;
    if(state.status!=='all'){
      if(['na','pending'].includes(state.status)){ if(r.applicability!==state.status) return false; }
      else if(r.applicability!=='yes' || r.status!==state.status) return false;
    }
    if(state.gapsOnly && r.applicability==='yes' && r.status==='full') return false;
    if(q && ![r.code,r.name,r.req,r.topicName,r.current,r.evidence,r.missing].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
}
function rowHtml(r){
  const applicability = r.applicability;
  const autoLabel = r.mode==='manual' ? '恢复自动' : '自动判定';
  const current = r.current ? `<div class="cell-current">当前：${esc(r.current)}</div>` : '';
  return `<tr data-key="${esc(r.key)}">
    <td><div class="cell-code">${esc(r.code)}</div><div class="cell-name">${esc(r.name)}</div><div class="cell-req">${esc(r.req)}</div>${current}</td>
    <td><select class="select cell-select" data-field="applicability">
      ${Object.entries(DiagnosisEngine.APPLICABILITY).map(([k,v])=>`<option value="${k}" ${k===applicability?'selected':''}>${v}</option>`).join('')}
    </select></td>
    <td><select class="select cell-select" data-field="status">
      <option value="auto" ${r.mode==='auto'?'selected':''}>${autoLabel}</option>
      ${Object.entries(DiagnosisEngine.STATUS).map(([k,v])=>`<option value="${k}" ${r.mode==='manual'&&k===r.status?'selected':''}>${v}</option>`).join('')}
    </select><div class="cell-reason">${applicability==='yes'?esc(DiagnosisEngine.STATUS[r.status] || ''):esc(DiagnosisEngine.APPLICABILITY[applicability])}${r.overridden?'<span class="manual-mark">人工</span>':''}<br>${esc(r.reason)}</div></td>
    <td><input class="input cell-input" data-field="evidence" value="${esc(r.evidence)}" placeholder="报告章节／证据来源"><input class="input cell-page" data-field="page" value="${esc(r.page)}" placeholder="页码"></td>
    <td><input class="input cell-input" data-field="gap" value="${esc(r.missing)}" placeholder="缺失要素"><div class="cell-reason">${r.score===null?'不计分':'折算 '+r.score+' 分'} · ${r.checked?'已核对':'未核对'}</div></td>
    <td><div class="row-actions"><button type="button" class="tool-btn" data-action="jump">去补资料</button><button type="button" class="tool-btn" data-action="reset" ${r.overridden?'':'disabled'}>恢复自动</button></div></td>
  </tr>`;
}
function renderRows(){
  const rows = filteredRows(), visible = rows.slice(0,state.limit);
  document.getElementById('rowSummary').textContent = `筛选得到 ${rows.length} 项，当前显示 ${visible.length} 项；修改人工复核后自动重算全部汇总。`;
  document.getElementById('detailRows').innerHTML = visible.length ? visible.map(rowHtml).join('') : '<tr><td colspan="6" class="empty-row">没有符合当前筛选条件的指标。</td></tr>';
  document.getElementById('moreWrap').hidden = rows.length<=state.limit;
  document.querySelectorAll('#detailRows [data-field]').forEach(el=>{
    el.addEventListener(el.tagName==='SELECT'?'change':'change',()=>{
      const key=el.closest('tr').dataset.key;
      setOverride(key,el.dataset.field,el.value);
    });
  });
  document.querySelectorAll('#detailRows [data-action="jump"]').forEach(b=>b.onclick=()=>{
    const r=DIAGNOSIS.allRows.find(x=>x.key===b.closest('tr').dataset.key); if(r) jumpToItem(r.std,r.code);
  });
  document.querySelectorAll('#detailRows [data-action="reset"]').forEach(b=>b.onclick=()=>resetOverride(b.closest('tr').dataset.key));
}
function setOverride(key,field,value){
  const ov = store.diagnosis.items[key] || {};
  if(field==='status'){
    if(value==='auto') delete ov.status; else ov.status=value;
  }else if(value==='yes' && field==='applicability') delete ov.applicability;
  else if(value==='') delete ov[field];
  else ov[field]=value;
  if(Object.keys(ov).length) store.diagnosis.items[key]=ov; else delete store.diagnosis.items[key];
  saveStore(); rebuild(); renderAll(); notify('人工复核已保存，汇总已更新');
}
function resetOverride(key){
  delete store.diagnosis.items[key]; saveStore(); rebuild(); renderAll(); notify('已恢复自动判定');
}
function exportDiagnosis(){
  if(typeof XLSX==='undefined'){ notify('表格组件未加载，请检查网络后刷新'); return; }
  if(!DIAGNOSIS.standards.length){ notify('尚未选择披露标准'); return; }
  const wb=XLSX.utils.book_new();
  const summaryRows=[['披露标准','指标总数','适用指标','已完整披露','部分披露','未披露','待确认','不适用','折算分','披露率','可否发布披露率']];
  DIAGNOSIS.standards.forEach(s=>summaryRows.push([s.name,s.total,s.applicable,s.full,s.part,s.none,s.pending,s.na,s.score,s.publishable?s.rate:null,s.publishable?'是':'否']));
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(summaryRows),'标准汇总');
  const topicRows=[['披露标准','原生议题','指标总数','适用指标','已完整披露','部分披露','未披露','待确认','不适用','折算分','披露率']];
  DIAGNOSIS.standards.forEach(s=>s.topics.forEach(t=>topicRows.push([s.name,t.name,t.total,t.applicable,t.full,t.part,t.none,t.pending,t.na,t.score,t.publishable?t.rate:null])));
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(topicRows),'议题汇总');
  const detailRows=[['年度','披露标准','原生议题','指标编号','指标名称','披露要求','适用性','披露状态','判定方式','折算分','当前填报','证据来源','页码','缺失要素','判定理由','已核对']];
  DIAGNOSIS.standards.forEach(s=>s.rows.forEach(r=>detailRows.push([r.year,r.stdName,r.topicName,r.code,r.name,r.req,DiagnosisEngine.APPLICABILITY[r.applicability],r.applicability==='yes'?DiagnosisEngine.STATUS[r.status]:DiagnosisEngine.APPLICABILITY[r.applicability],r.mode==='manual'?'人工复核':'自动判定',r.score,r.current,r.evidence,r.page,r.missing,r.reason,r.checked?'是':'否'])));
  const detailSheet=XLSX.utils.aoa_to_sheet(detailRows);
  detailSheet['!cols']=[{wch:10},{wch:34},{wch:24},{wch:12},{wch:30},{wch:60},{wch:16},{wch:16},{wch:12},{wch:10},{wch:45},{wch:40},{wch:10},{wch:20},{wch:55},{wch:10}];
  XLSX.utils.book_append_sheet(wb,detailSheet,'指标明细');
  const notes=[['项目','说明'],['诊断口径','基于当前年度工作底稿，不是对原报告全文的机器审计，不构成法律合规、鉴证或评级意见。'],['未披露','自动判定为未披露仅表示当前底稿未填，仍需回到原报告检索并人工复核。'],['状态折算','完整=1、部分=0.5、未披露=0；各标准独立计算披露率，不生成跨标准总分。'],['范围规则','不适用与适用性待确认不进入分母；存在待确认项时披露率留空。'],['证据规则','人工证据优先，其次为填报页证据来源、当前填报内容；页码只保留人工填写值。'],['人工复核','按年度＋标准＋指标保存，人工披露状态优先于自动判定，可恢复自动。'],['公司',store.meta.company||''],['年度',store.meta.year||''],['导出时间',new Date().toLocaleString('zh-CN')]];
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(notes),'口径说明');
  const name=(store.meta.company||'ESG项目').replace(/[\\/:*?"<>|]/g,'_')+'_'+(store.meta.year||'未填年度')+'_披露诊断.xlsx';
  XLSX.writeFile(wb,name);
  store.ui.lastExport=Date.now(); saveStore(); notify('诊断工作底稿已导出');
}
function jumpToItem(std,code){ location.href='index.html?std='+encodeURIComponent(std)+'&code='+encodeURIComponent(code); }

document.getElementById('filterStd').addEventListener('change',function(){ state.std=this.value; state.topic='all'; state.limit=50; renderAll(); });
document.getElementById('filterTopic').addEventListener('change',function(){ state.topic=this.value; state.limit=50; renderRows(); });
document.getElementById('filterStatus').addEventListener('change',function(){ state.status=this.value; state.limit=50; renderRows(); });
document.getElementById('filterQuery').addEventListener('input',function(){ state.query=this.value.trim(); state.limit=50; renderRows(); });
document.getElementById('filterGaps').addEventListener('change',function(){ state.gapsOnly=this.checked; state.limit=50; renderRows(); });
document.getElementById('btnMore').addEventListener('click',()=>{ state.limit+=50; renderRows(); });
document.getElementById('btnReload').addEventListener('click',()=>{ location.reload(); });
document.getElementById('btnExport').addEventListener('click',exportDiagnosis);
window.addEventListener('storage',e=>{ if(e.key==='esgTool.v1') location.reload(); });
rebuild(); renderAll();
