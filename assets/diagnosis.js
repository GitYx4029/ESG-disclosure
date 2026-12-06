(function(root, factory){
  const api = factory();
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DiagnosisEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function(){
  'use strict';

  const STATUS = { full:'已完整披露', part:'部分披露', none:'未披露' };
  const APPLICABILITY = { yes:'纳入诊断', na:'不适用', pending:'适用性待确认' };
  const SCORE = { full:1, part:0.5, none:0 };
  const STD_ORDER = ['exchange','hkex','mof','issb'];

  function diagnosisKey(year, std, code){ return year + ':' + std + ':' + code; }
  function num(v){ const n = Number(v); return Number.isFinite(n) ? n : null; }
  function round(v){ return Math.round(v * 100) / 100; }
  function text(v){ return String(v===undefined || v===null ? '' : v).trim(); }
  function yearData(store, year){ return store.years && store.years[year] ? store.years[year] : {values:{},details:{}}; }
  function isFilled(store, std, code, yd){
    const v = yd.values && yd.values[std + ':' + code];
    if(v && String(v).trim()) return true;
    return !!((yd.details || {})[std + ':' + code] || []).some(d=>text(d.name) && text(d.val));
  }
  function detailsText(yd, key){
    return ((yd.details || {})[key] || []).filter(d=>text(d.name) && text(d.val)).map(d=>{
      return text(d.name) + '：' + text(d.val) + (text(d.unit) ? ' ' + text(d.unit) : '') + (text(d.note) ? '（' + text(d.note) + '）' : '');
    }).join('；');
  }

  function diagnoseOne(store, standards, stdKey, topic, it, order){
    const year = text(store.meta && store.meta.year);
    const yd = yearData(store, year);
    const dataKey = stdKey + ':' + it.code;
    const ov = store.diagnosis && store.diagnosis.items && store.diagnosis.items[diagnosisKey(year, stdKey, it.code)] || {};
    const applicability = APPLICABILITY[ov.applicability] ? ov.applicability : 'yes';
    const value = yd.values && yd.values[dataKey]!==undefined ? text(yd.values[dataKey]) : '';
    const detail = detailsText(yd, dataKey);
    const current = [value, detail].filter(Boolean).join('；');
    const filled = isFilled(store, stdKey, it.code, yd);
    const checked = !!(store.checked && store.checked[year + ':' + dataKey]);
    const src = store.itemMeta && store.itemMeta[dataKey] && text(store.itemMeta[dataKey].src) || '';
    const evidence = text(ov.evidence) || src || current;
    const hasText = filled && !/^-?\d+(\.\d+)?$/.test(value.replace(/,/g,''));
    const hasNum = /\d/.test(value) || ((yd.details || {})[dataKey] || []).some(d=>text(d.val) && num(String(d.val).replace(/,/g,''))!==null);
    let status = null, score = null, missing = '', reason = '', mode = 'auto';

    if(applicability === 'na'){
      reason = text(ov.reason) || '人工标记为不适用，不进入披露状态统计和分母。';
    }else if(applicability === 'pending'){
      reason = text(ov.reason) || '适用性尚未确认，暂不进入披露状态统计和分母。';
    }else if(STATUS[ov.status]){
      status = ov.status; score = SCORE[status]; mode = 'manual';
      missing = text(ov.gap);
      reason = text(ov.reason) || '人工复核判定为“' + STATUS[status] + '”。';
    }else if(!filled){
      status = 'none'; score = 0; missing = '填报内容';
      reason = '当前底稿未填，提示收资缺口；不代表已对原报告全文检索后确认未披露。';
    }else if(it.type !== 'text' && !hasNum && hasText){
      status = 'part'; score = 0.5; missing = '定量值';
      reason = '已有文字内容，但定量／混合指标未识别到数值，暂按部分披露。';
    }else if(!checked){
      status = 'part'; score = 0.5; missing = '完整性复核';
      reason = '已有填报内容，但尚未标记“已核对”，完整性仍待确认。';
    }else{
      status = 'full'; score = 1;
      reason = '已有填报内容且已核对；披露完整性仍可由人工复核修正。';
    }
    if(text(ov.gap)) missing = text(ov.gap);
    return {
      key:diagnosisKey(year, stdKey, it.code), year, std:stdKey, stdName:standards[stdKey].name,
      topic:topic.id, topicName:topic.name, code:it.code, name:it.name, type:it.type, unit:it.unit || '',
      req:it.req || '', order, value, detail, current, filled, checked,
      applicability, status, score, mode, missing, reason, evidence,
      page:text(ov.page), overridden:!!Object.keys(ov).length
    };
  }

  function aggregate(rows){
    const applicableRows = rows.filter(r=>r.applicability==='yes');
    const full = applicableRows.filter(r=>r.status==='full').length;
    const part = applicableRows.filter(r=>r.status==='part').length;
    const none = applicableRows.filter(r=>r.status==='none').length;
    const na = rows.filter(r=>r.applicability==='na').length;
    const pending = rows.filter(r=>r.applicability==='pending').length;
    const applicable = applicableRows.length;
    const score = round(full + part * 0.5);
    return {
      total:rows.length, applicable, full, part, none, na, pending, score,
      rate:applicable ? round(score / applicable * 100) : null,
      publishable:pending===0 && applicable>0
    };
  }

  function topicStatus(a){
    if(!a.applicable) return a.pending ? 'pending' : 'na';
    if(a.full===a.applicable) return 'full';
    if(a.part || a.full) return 'part';
    return 'none';
  }

  function build(store, standards, selected){
    const stdKeys = (selected && selected.length ? selected : Object.keys(standards)).filter(k=>standards[k]);
    const allRows = [];
    const results = stdKeys.map(stdKey=>{
      const topics = standards[stdKey].topics.map(topic=>{
        const rows = topic.items.map((it,i)=>diagnoseOne(store, standards, stdKey, topic, it, i));
        allRows.push(...rows);
        const agg = aggregate(rows);
        const completed = rows.filter(r=>r.status==='full');
        const gaps = rows.filter(r=>r.status==='part' || r.status==='none');
        return { id:topic.id, name:topic.name, ...agg, rows,
          status:topicStatus(agg),
          found:completed.length ? completed.map(r=>r.name).join('、') : '暂无经完整披露的指标',
          gaps };
      });
      const rows = topics.flatMap(t=>t.rows);
      return { key:stdKey, name:standards[stdKey].name, ...aggregate(rows), topics, rows };
    });
    const overallAgg = aggregate(allRows);
    const overall = {
      instances:allRows.length, applicable:overallAgg.applicable, full:overallAgg.full,
      part:overallAgg.part, none:overallAgg.none, na:overallAgg.na, pending:overallAgg.pending
    };
    return { year:text(store.meta && store.meta.year), company:text(store.meta && store.meta.company), standards:results, overall, allRows };
  }

  function findStandard(result, stdKey){ return result && result.standards.find(s=>s.key===stdKey) || null; }

  return { STATUS, APPLICABILITY, SCORE, STD_ORDER, diagnosisKey, build, findStandard, aggregate };
});
