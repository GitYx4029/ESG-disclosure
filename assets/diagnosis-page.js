/* ESG 披露诊断工作台 · 页面交互（与填报页共用 DiagnosisEngine） */
(function(){
  const LS_KEY = 'esgTool.v1';
  const STATUS = DiagnosisEngine.STATUS;
  let store = loadStore();
  let result = null;
  const state = { std:null, topic:'all', status:'all', query:'', gapsOnly:false, limit:50 };
  let toastTimer = null;

  function loadStore(){
    try{
      const s = JSON.parse(localStorage.getItem(LS_KEY));
      if(s && s.years) return s;
    }catch(e){}
    return { meta:{ year:String(new Date().getFullYear()) }, stdSel:[], years:{}, itemMeta:{}, checked:{}, diagnosis:{items:{}}, ui:{} };
  }
  function saveStore(){ localStorage.setItem(LS_KEY, JSON.stringify(store)); }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }
  function shortName(k){ return { hkex:'港交所ESG守则', mof:'财政部披露准则', exchange:'沪深北指引', issb:'ISSB（S1/S2）' }[k] || k; }
  function pct(v){ return v==null ? '—' : Number(v).toFixed(2) + '%'; }
  function currentStandard(){ return DiagnosisEngine.findStandard(result, state.std); }
  function toast(msg){
    const el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(()=>el.classList.remove('show'), 2200);
  }
  function statusLabel(r){ return r.applicability==='yes' ? r.statusLabel : r.applicabilityLabel; }
  function jumpToItem(std, code){ location.href = 'index.html?std=' + encodeURIComponent(std) + '&code=' + encodeURIComponent(code); }

  function rebuild(){
    result = DiagnosisEngine.build(store, STANDARDS, store.stdSel || []);
    if(!state.std || !result.standards.some(s=>s.key===state.std)) state.std = result.standards.length ? result.standards[0].key : null;
    renderAll();
  }

  function renderAll(){
    document.getElementById('metaLine').textContent = result.meta.company + ' · ' + result.meta.year + ' 年度' + (result.meta.scope ? ' · ' + result.meta.scope : '');
    renderStandards();
    renderTopics();
    renderFilterOptions();
    renderRows();
  }

  function renderStandards(){
    const box = document.getElementById('standardCards');
    if(!result.standards.length){
      box.innerHTML = '<div class="empty-row">尚未选择披露标准。请先返回收资填报页保存标准选择。</div>';
      document.getElementById('scopeNote').textContent = '';
      return;
    }
    box.innerHTML = result.standards.map(s=>
      '<button class="std-summary'+(s.key===state.std?' active':'')+'" data-std="'+esc(s.key)+'">'+
        '<div class="ss-name">'+esc(s.name)+'</div>'+
        '<div class="ss-rate">'+(s.pending ? '暂缓' : pct(s.rate))+' <small>收资齐备度</small></div>'+
        '<div class="ss-counts">适用 '+s.applicable+' 项 · 等权工作底稿折算 '+s.score+' / '+s.applicable+'</div>'+
        '<div class="ss-counts">资料齐备 '+s.full+'（已核对 '+s.checked+'） · 资料待补 '+s.part+' · 未收资 '+s.none+'</div>'+
        '<div class="ss-flags">'+(s.pending?'待确认 '+s.pending+' 项；':'')+(s.na?'不适用 '+s.na+' 项；':'')+(s.evidenceMissing?'证据待补 '+s.evidenceMissing+' 项':'')+'</div>'+
      '</button>'
    ).join('');
    box.querySelectorAll('[data-std]').forEach(b=>b.addEventListener('click', ()=>{
      state.std = b.dataset.std; state.topic = 'all'; state.limit = 50;
      renderAll();
    }));
    const o = result.overall;
    document.getElementById('scopeNote').textContent = result.note + ' 当前共 '+o.instances+' 个标准指标实例：适用 '+o.applicable+'、待确认 '+o.pending+'、不适用 '+o.na+'。';
  }

  function renderTopics(){
    const s = currentStandard();
    document.getElementById('topicTitle').textContent = s ? shortName(s.key)+' · 议题表现' : '议题表现';
    const box = document.getElementById('topicGrid');
    if(!s){ box.innerHTML = ''; return; }
    box.innerHTML = s.topics.map(t=>
      '<article class="topic-card">'+
        '<div class="topic-head"><h3>'+esc(t.name)+'</h3><span class="topic-status '+t.status+'">'+(t.status==='na'?'无适用指标':t.status==='pending'?'适用性待确认':DiagnosisEngine.STATUS[t.status])+'</span></div>'+
        '<div class="topic-counts">适用 '+t.applicable+' 项 · 资料齐备 '+t.full+' · 资料待补 '+t.part+' · 未收资 '+t.none+(t.pending?' · 待确认 '+t.pending:'')+(t.na?' · 不适用 '+t.na:'')+'</div>'+
        '<div class="topic-found">'+esc(t.found)+'</div>'+
        (t.gaps.length ? '<div class="topic-gaps">'+t.gaps.slice(0,4).map(r=>'<button class="gap-link" data-jump="'+esc(r.code)+'">'+esc(r.code)+' '+esc(r.name || r.req.slice(0,18))+'</button>').join('')+(t.gaps.length>4?'<span class="row-summary">等 '+t.gaps.length+' 项</span>':'')+'</div>' : '<div class="no-gap">当前议题无收资缺口</div>')+
      '</article>'
    ).join('');
    box.querySelectorAll('[data-jump]').forEach(b=>b.addEventListener('click', ()=>jumpToItem(s.key, b.dataset.jump)));
  }

  function renderFilterOptions(){
    const s = currentStandard();
    const topic = document.getElementById('filterTopic');
    topic.innerHTML = '<option value="all">全部议题</option>' + (s ? s.topics.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('') : '');
    topic.value = state.topic;
    document.getElementById('filterStatus').value = state.status;
    document.getElementById('filterQuery').value = state.query;
    document.getElementById('filterGaps').checked = state.gapsOnly;
  }

  function filteredRows(){
    const s = currentStandard();
    if(!s) return [];
    const q = state.query.trim().toLowerCase();
    return s.rows.filter(r=>{
      if(state.topic!=='all' && r.topicId!==state.topic) return false;
      if(state.status==='pending' || state.status==='na'){
        if(r.applicability!==state.status) return false;
      }else if(state.status!=='all' && r.status!==state.status) return false;
      if(state.gapsOnly && (r.applicability==='na' || (r.applicability==='yes' && r.status==='full'))) return false;
      if(q){
        const hay = [r.code,r.name,r.req,r.topic,r.evidence,r.source,r.dept,r.current].join(' ').toLowerCase();
        if(!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function selectHtml(r, field, values, current, disabled){
    return '<select class="select cell-select" data-field="'+field+'" '+(disabled?'disabled':'')+'>'+
      values.map(v=>'<option value="'+v[0]+'"'+(v[0]===current?' selected':'')+'>'+v[1]+'</option>').join('')+'</select>';
  }

  function rowHtml(r){
    const statusVal = r.mode==='manual' ? r.status : 'auto';
    return '<tr data-key="'+esc(r.key)+'">'+
      '<td><span class="cell-code">'+esc(r.code)+'</span><div class="cell-name">'+esc(r.name || '未命名指标')+(r.hasOverride?'<span class="manual-mark">人工复核</span>':'')+'</div><div class="cell-req">'+esc(r.req)+'</div>'+(r.current?'<div class="cell-current">当前：'+esc(r.current)+'</div>':'')+(r.factId?'<div class="cell-current">⌘ 同源引用：'+esc(r.factName)+'</div>':'')+'</td>'+
      '<td>'+selectHtml(r,'applicability',[['yes','纳入诊断'],['na','不适用'],['pending','待确认']],r.applicability,false)+'</td>'+
      '<td>'+selectHtml(r,'status',[['auto','自动判定'],['full','资料齐备'],['part','资料待补'],['none','未收资']],statusVal,r.applicability!=='yes')+'<div class="cell-reason"><b>'+esc(statusLabel(r))+'</b><br>'+esc(r.reason)+'</div></td>'+
      '<td><input class="input cell-input" data-field="evidence" value="'+esc(r.hasReportEvidence?r.evidence:'')+'" placeholder="报告原文证据或摘要"><input class="input cell-page" data-field="page" value="'+esc(r.page)+'" placeholder="页码">'+
        selectHtml(r,'disclosureStatus',[['','不作披露判断'],['full','完整披露'],['part','部分披露'],['none','未披露']],r.disclosureStatus||'',!r.hasReportEvidence)+
        '<div class="cell-reason">'+esc(r.disclosureStatusLabel)+'</div>'+(!r.hasReportEvidence&&r.evidence?'<div class="cell-reason">工作底稿来源：'+esc(r.evidence)+'</div>':'')+'</td>'+
      '<td><input class="input cell-input" data-field="gap" value="'+esc(r.missing)+'" placeholder="缺失要素"><div class="cell-reason">'+esc(r.suggestion)+'</div></td>'+
      '<td><div class="row-actions"><button class="tool-btn" data-jump="'+esc(r.code)+'">去补资料</button>'+(r.hasOverride?'<button class="tool-btn" data-reset="'+esc(r.key)+'">恢复自动</button>':'')+'</div></td>'+
    '</tr>';
  }

  function renderRows(){
    const rows = filteredRows();
    const visible = rows.slice(0,state.limit);
    document.getElementById('rowSummary').textContent = '筛选结果 '+rows.length+' 项；当前显示 '+visible.length+' 项。筛选不改变诊断分母。';
    const box = document.getElementById('detailRows');
    if(!rows.length){ box.innerHTML = '<div class="empty-row">当前筛选条件下没有指标</div>'; return; }
    box.innerHTML = '<div class="table-scroll"><table class="diag-table"><thead><tr><th>指标与当前内容</th><th>适用性</th><th>收资状态与理由</th><th>报告证据 / 披露判断</th><th>缺失要素与建议</th><th>操作</th></tr></thead><tbody>'+
      visible.map(rowHtml).join('')+'</tbody></table></div>'+
      (rows.length>visible.length?'<div class="more-wrap"><button class="tool-btn" id="btnMore">再显示 50 项（剩余 '+(rows.length-visible.length)+'）</button></div>':'');
    box.querySelectorAll('tbody [data-jump]').forEach(b=>b.addEventListener('click', ()=>jumpToItem(state.std,b.dataset.jump)));
    box.querySelectorAll('[data-reset]').forEach(b=>b.addEventListener('click', ()=>resetOverride(b.dataset.reset)));
    const more = document.getElementById('btnMore');
    if(more) more.addEventListener('click', ()=>{ state.limit += 50; renderRows(); });
  }

  function setOverride(key, field, value){
    const year = result.meta.year;
    const dkey = DiagnosisEngine.diagnosisKey(year, key.split(':')[0], key.split(':').slice(1).join(':'));
    store.diagnosis = store.diagnosis || { items:{} };
    store.diagnosis.items = store.diagnosis.items || {};
    const ov = store.diagnosis.items[dkey] || {};
    if(field==='status' && value==='auto') delete ov.status;
    else ov[field] = value;
    store.diagnosis.items[dkey] = ov;
    saveStore();
    rebuild();
    toast('已保存人工复核，并同步更新汇总');
  }
  function resetOverride(key){
    const year = result.meta.year;
    const dkey = DiagnosisEngine.diagnosisKey(year, key.split(':')[0], key.split(':').slice(1).join(':'));
    if(store.diagnosis && store.diagnosis.items) delete store.diagnosis.items[dkey];
    saveStore(); rebuild(); toast('已恢复按当前填报自动判定');
  }

  function exportDiagnosis(){
    if(typeof XLSX==='undefined'){ alert('Excel 组件未加载'); return; }
    if(!result.standards.length){ alert('请先选择披露标准'); return; }
    const wb = XLSX.utils.book_new();
    const stdRows = [['标准','版本/依据','指标总数','适用指标','资料齐备','资料待补','未收资','不适用','待确认','工作底稿折算分','分母','收资齐备度%','证据待补']];
    const topicRows = [['标准','议题','适用指标','资料齐备','资料待补','未收资','不适用','待确认','工作底稿折算分','分母','收资齐备度%']];
    const itemRows = [['报告年度','标准','议题','编号','指标名称','指标性质','单位','披露要求','适用性','收资状态','披露证据判断','工作底稿折算分','判定方式','判定理由','缺失要素','改进建议','报告原文证据','页码','责任部门','来源说明','当前填报','源事实']];
    result.standards.forEach(s=>{
      stdRows.push([s.name,s.basis,s.total,s.applicable,s.full,s.part,s.none,s.na,s.pending,s.score,s.applicable,s.pending?'':s.rate,s.evidenceMissing]);
      s.topics.forEach(t=>topicRows.push([s.name,t.name,t.applicable,t.full,t.part,t.none,t.na,t.pending,t.score,t.applicable,t.pending?'':t.rate]));
      s.rows.forEach(r=>itemRows.push([result.meta.year,s.name,r.topic,r.code,r.name,r.type,r.unit,r.req,r.applicabilityLabel,r.applicability==='yes'?r.statusLabel:'',r.disclosureStatusLabel,r.score==null?'':r.score,r.mode==='manual'?'人工复核':'自动判定',r.reason,r.missing,r.suggestion,r.hasReportEvidence?r.evidence:'',r.page,r.dept,r.source,r.current,r.factName]));
    });
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(stdRows),'标准汇总');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(topicRows),'议题汇总');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(itemRows),'指标明细');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['判定口径'],[result.note]].concat(result.rules.map(r=>[r]))),'口径说明');
    store.ui = store.ui || {}; store.ui.lastExport = Date.now(); saveStore();
    const filename = 'ESG收资缺口诊断_' + result.meta.company + '_' + result.meta.year + '.xlsx';
    XLSX.writeFile(wb,filename);
    toast('已导出同一诊断快照：4 张工作表');
  }

  document.getElementById('btnRefresh').addEventListener('click', ()=>{ store = loadStore(); rebuild(); toast('已读取最新填报与核对状态'); });
  document.getElementById('btnExport').addEventListener('click', exportDiagnosis);
  document.getElementById('filterTopic').addEventListener('change', function(){ state.topic=this.value; state.limit=50; renderRows(); });
  document.getElementById('filterStatus').addEventListener('change', function(){ state.status=this.value; state.limit=50; renderRows(); });
  document.getElementById('filterQuery').addEventListener('input', function(){ state.query=this.value; state.limit=50; renderRows(); });
  document.getElementById('filterGaps').addEventListener('change', function(){ state.gapsOnly=this.checked; state.limit=50; renderRows(); });
  document.getElementById('detailRows').addEventListener('change', e=>{
    const el = e.target.closest('[data-field]');
    if(!el) return;
    const tr = el.closest('tr[data-key]');
    if(tr) setOverride(tr.dataset.key,el.dataset.field,el.value);
  });
  window.addEventListener('storage', e=>{ if(e.key===LS_KEY){ store=loadStore(); rebuild(); } });

  rebuild();
})();
