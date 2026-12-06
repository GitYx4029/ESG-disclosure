/* =========================================================
   ESG 披露诊断 · 共享规则引擎
   唯一数据源：当前年度填报 + 已核对状态 + 指标级人工复核。
   注意：这是工作底稿诊断，不替代对原始报告全文的证据审计。
   ========================================================= */
(function(root, factory){
  const api = factory();
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DiagnosisEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function(){

  const STATUS = { full:'已完整披露', part:'部分披露', none:'未披露' };
  const APPLICABILITY = { yes:'纳入诊断', na:'不适用', pending:'适用性待确认' };
  const SCORE = { full:1, part:0.5, none:0 };
  const STD_ORDER = ['exchange','hkex','mof','issb'];

  function str(v){ return String(v==null ? '' : v).trim(); }
  function round(n){ return Math.round((n + Number.EPSILON) * 100) / 100; }
  function diagnosisKey(year, std, code){ return year + ':' + std + ':' + code; }
  function valueKey(std, code){ return std + ':' + code; }

  function overrideFor(store, year, std, code){
    const d = store.diagnosis || {};
    const items = d.items || {};
    return items[diagnosisKey(year, std, code)] || {};
  }

  function valueSummary(v, unit){
    const num = str(v.v), text = str(v.t);
    if(num) return num + (unit ? ' ' + unit : '');
    if(text) return text.length > 160 ? text.slice(0,160) + '…' : text;
    return '';
  }

  function diagnoseOne(store, standards, stdKey, topic, it, order){
    const meta = store.meta || {};
    const year = str(meta.year);
    const yd = (store.years && store.years[year]) || { values:{} };
    const v = (yd.values && yd.values[valueKey(stdKey,it.code)]) || {};
    const im = (store.itemMeta && store.itemMeta[valueKey(stdKey,it.code)]) || {};
    const ov = overrideFor(store, year, stdKey, it.code);
    const applicability = ['yes','na','pending'].includes(ov.applicability) ? ov.applicability : 'yes';
    const checked = !!(store.checked && store.checked[diagnosisKey(year,stdKey,it.code)]);
    const hasNum = !!str(v.v), hasText = !!str(v.t), filled = hasNum || hasText;
    const current = valueSummary(v, it.unit);

    let status = null, score = null, reason = '', missing = '', mode = 'auto';
    if(applicability === 'na'){
      reason = str(ov.reason) || '人工标记为不适用；不进入三类状态和披露率分母。';
    }else if(applicability === 'pending'){
      reason = str(ov.reason) || '适用性待确认；确认前不进入三类状态，当前标准暂不发布披露率。';
    }else if(STATUS[ov.status]){
      status = ov.status; score = SCORE[status]; mode = 'manual';
      reason = str(ov.reason) || '由诊断人员在当前工作底稿上人工修正为“' + STATUS[status] + '”。';
    }else if(!filled){
      status = 'none'; score = 0;
      reason = '当前年度工作底稿未填报；这是收资缺口提示，不等同于已完成原报告全文检索后的未披露结论。';
      missing = '填报内容';
    }else if(it.type !== 'text' && !hasNum && hasText){
      status = 'part'; score = 0.5;
      reason = '定量／混合指标已有实质性文字，但缺少定量值，按部分披露保守列示。';
      missing = '定量值';
    }else if(!checked){
      status = 'part'; score = 0.5;
      reason = '已有填报内容，但尚未标记“已核对”；完整性未经确认前，按部分披露保守列示。';
      missing = '完整性复核';
    }else{
      status = 'full'; score = 1;
      reason = '当前年度已填报，且已由人工标记“已核对”。';
    }

    let suggestion = '';
    if(applicability === 'na') suggestion = '保留不适用依据，不安排补填。';
    else if(applicability === 'pending') suggestion = '先核实主体、报告期和事项条件，再决定是否纳入诊断。';
    else if(status === 'none') suggestion = '按披露要求补充：' + (it.req || it.name || it.code);
    else if(missing === '定量值') suggestion = '补充定量值与单位，并核对报告期、统计范围和必要分项。';
    else if(status === 'part') suggestion = '核对内容是否覆盖全部披露要求；确认后在填报页标记“已核对”，或在此人工修正状态。';
    else suggestion = '保留填报内容、证据来源和复核记录。';

    const evidence = str(ov.evidence) || str(im.src) || current;
    return {
      key: valueKey(stdKey,it.code),
      diagnosisKey: diagnosisKey(year,stdKey,it.code),
      std: stdKey, code: it.code, name: it.name || '',
      req: it.req || '', type: it.type, unit: it.unit || '',
      topicId: topic.id, topic: topic.name, group: it.g || '', lv2: it.lv2 || '',
      order: order,
      applicability: applicability,
      applicabilityLabel: APPLICABILITY[applicability],
      status: status, statusLabel: status ? STATUS[status] : '—', score: score,
      mode: mode, reason: reason,
      missing: str(ov.gap) || missing,
      suggestion: suggestion,
      evidence: evidence,
      page: str(ov.page),
      source: str(im.src), dept: str(im.dept),
      current: current, checked: checked,
      hasOverride: !!Object.keys(ov).length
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
      total: rows.length,
      applicable: applicable, full: full, part: part, none: none,
      na: na, pending: pending, score: score,
      rate: applicable ? round(score / applicable * 100) : null,
      publishable: pending===0 && applicable>0,
      evidenceMissing: applicableRows.filter(r=>r.status!=='none' && !r.evidence).length
    };
  }

  function topicStatus(a){
    if(a.pending) return 'pending';
    if(!a.applicable) return 'na';
    if(a.full===a.applicable) return 'full';
    if(a.none===a.applicable) return 'none';
    return 'part';
  }

  function build(store, standards, selected){
    const meta = store.meta || {};
    const requested = (selected && selected.length ? selected : (store.stdSel || [])).filter(k=>standards[k]);
    const sel = STD_ORDER.filter(k=>requested.includes(k)).concat(requested.filter(k=>!STD_ORDER.includes(k)));
    const standardsOut = [];
    const allRows = [];

    sel.forEach(stdKey=>{
      const std = standards[stdKey];
      const stdRows = [];
      const topics = std.topics.map(topic=>{
        const rows = topic.items.map((it,i)=>{
          const r = diagnoseOne(store, standards, stdKey, topic, it, i);
          stdRows.push(r); allRows.push(r); return r;
        });
        const a = aggregate(rows);
        const gaps = rows.filter(r=>r.applicability==='yes' && r.status!=='full')
          .slice().sort((x,y)=>{
            const px = x.status==='part' ? 0 : 1, py = y.status==='part' ? 0 : 1;
            return px-py || x.order-y.order;
          });
        return Object.assign({}, a, {
          id: topic.id, name: topic.name,
          status: topicStatus(a),
          rows: rows,
          gaps: gaps,
          gapNames: gaps.slice(0,4).map(r=>r.code + ' ' + (r.name || r.req.slice(0,20))),
          found: a.full+a.part
            ? '已完整披露 ' + a.full + ' 项、部分披露 ' + a.part + ' 项；填报内容、证据与缺口可在下方指标明细核对。'
            : '当前工作底稿尚无已填报内容；请从下方缺口回到填报页安排收资。'
        });
      });
      const a = aggregate(stdRows);
      standardsOut.push(Object.assign({}, a, {
        key: stdKey, name: std.name, basis: std.basis,
        topics: topics, rows: stdRows
      }));
    });

    const overallAgg = aggregate(allRows);
    const overall = {
      instances: allRows.length,
      applicable: overallAgg.applicable,
      full: overallAgg.full, part: overallAgg.part, none: overallAgg.none,
      na: overallAgg.na, pending: overallAgg.pending
    };
    return {
      mode: 'workpaper',
      meta: {
        company: str(meta.company) || '未命名公司',
        year: str(meta.year), scope: str(meta.scope),
        generatedAt: new Date().toISOString()
      },
      standards: standardsOut,
      overall: overall,
      note: '按标准指标实例统计，未跨标准去重；不生成跨标准总分。披露率为等权工作底稿完备度，不是法律合规得分或评级预测。',
      rules: [
        '已填报且已核对 → 已完整披露',
        '已填报未核对，或定量／混合指标缺数值 → 部分披露',
        '当前底稿未填报 → 未披露（仅作收资缺口提示）',
        '人工判定优先；不适用与适用性待确认不进入三类状态分母'
      ]
    };
  }

  function findStandard(result, stdKey){
    return result.standards.find(s=>s.key===stdKey) || result.standards[0] || null;
  }

  return {
    STATUS: STATUS, APPLICABILITY: APPLICABILITY, SCORE: SCORE,
    diagnosisKey: diagnosisKey, build: build, aggregate: aggregate,
    findStandard: findStandard
  };
});
