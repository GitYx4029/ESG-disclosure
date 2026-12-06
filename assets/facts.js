/* =========================================================
   R1 同源数据中心：稳定源事实 + 标准指标引用
   精确复用不意味着自动核对；待确认链接必须人工确认。
   ========================================================= */
(function(root, factory){
  const api = factory();
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FactEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function(){
  const DEFS = [
    { id:'scope1_total', name:'范围一温室气体排放总量', unit:'吨二氧化碳当量', boundary:'披露主体拥有或控制的来源；须与组织边界、报告期一致', basis:'V5 序号180：Scope1GreenhouseGasEmissions（decimal）' },
    { id:'scope2_total', name:'范围二温室气体排放总量（通用口径）', unit:'吨二氧化碳当量', boundary:'外购电力、蒸汽、供暖或制冷；须注明位置法／市场法，不能替代两类专项总量', basis:'V5 序号181：Scope2GreenhouseGasEmissions（decimal）' },
    { id:'scope2_location', name:'范围二排放——位置法', unit:'吨二氧化碳当量', boundary:'仅基于位置的范围二总量；合约文书等文字另行填报', basis:'按现有标准原生披露点复核，不与通用范围二总量自动合并' },
    { id:'scope2_market', name:'范围二排放——市场法', unit:'吨二氧化碳当量', boundary:'仅基于市场的范围二总量；不与位置法或通用总量自动合并', basis:'按现有标准原生披露点复核' },
    { id:'scope3_total', name:'范围三温室气体排放总量', unit:'吨二氧化碳当量', boundary:'价值链上游和下游；须记录纳入类别与核算边界', basis:'V5 序号182：Scope3GreenhouseGasEmissions（decimal）' },
    { id:'water_consumption', name:'总耗水量', unit:'吨', boundary:'耗水量，不等同于取水量或市政供水量', basis:'V5 序号260为总耗水量；序号261、264为取水相关口径，不自动复用' },
    { id:'energy_total', name:'能源消耗总量', unit:'吨标准煤', boundary:'直接与间接能源统一折算后的综合能耗；保留折算依据', basis:'V5 序号236：能源消耗总量，无独立官方元素' },
    { id:'clean_energy_total', name:'清洁能源使用总量', unit:'吨标准煤', boundary:'清洁能源合计量，不与按种类分项混用', basis:'V5 序号241／242共用元素；合计与分类须分别记录' },
    { id:'clean_energy_ratio', name:'清洁能源使用比例', unit:'%', boundary:'合计比例；百分数按 13.8 表示 13.8%，不自动转成 0.138', basis:'V5 序号243／244共用元素；合计与分类须分别记录' },
    { id:'ghg_intensity_revenue', name:'范围一＋范围二排放强度（营收口径）', unit:'吨二氧化碳当量/万元营收', boundary:'分母币种、营收单位与范围一／二边界必须一致', basis:'按现有标准原生披露点复核；不同营收单位只作待确认映射' },
    { id:'employees_total', name:'员工／雇员总人数', unit:'人', boundary:'期末或平均时点、在职范围、用工类型须一致', basis:'V5 序号510：员工构成语境为 stringItemType，并非独立 integer 元素' },
    { id:'rd_spend_actual', name:'报告期实际研发投入', unit:'万元', boundary:'报告期实际投入，不是战略目标相关计划投入', basis:'V5 序号387无直接官方元素；不得映射为序号383计划研发投入' },
    { id:'rd_headcount', name:'研发团队总人数', unit:'人', boundary:'研发人员定义、时点与统计范围须一致', basis:'V5 序号388无直接官方元素' }
  ];

  const LINKS = [
    ['scope1_total','exchange','M37','exact'],['scope1_total','hkex','H51','exact'],['scope1_total','mof','F136','exact'],['scope1_total','issb','I85','exact'],
    ['scope2_total','exchange','M38','exact'],['scope2_total','hkex','H52','exact'],['scope2_total','mof','F137','exact'],['scope2_total','issb','I86','exact'],
    ['scope2_location','mof','F161','exact'],['scope2_location','issb','I87','exact'],['scope2_location','hkex','H55','pending'],
    ['scope2_market','mof','F163','exact'],['scope2_market','issb','I88','exact'],
    ['scope3_total','exchange','M39','exact'],['scope3_total','hkex','H53','exact'],['scope3_total','mof','F138','exact'],['scope3_total','issb','I89','exact'],
    ['water_consumption','exchange','M70','exact'],['water_consumption','hkex','H13','exact'],
    ['energy_total','exchange','M51','exact'],
    ['clean_energy_total','exchange','M56','exact'],
    ['clean_energy_ratio','exchange','M57','exact'],
    ['ghg_intensity_revenue','exchange','M40','exact'],['ghg_intensity_revenue','hkex','H56','pending'],
    ['employees_total','exchange','M224','exact'],['employees_total','hkex','H67','pending'],
    ['rd_spend_actual','exchange','M152','exact'],
    ['rd_headcount','exchange','M153','exact']
  ].map(x=>({ factId:x[0], std:x[1], code:x[2], mode:x[3], key:x[1]+':'+x[2] }));

  const DEF_MAP = Object.fromEntries(DEFS.map(d=>[d.id,d]));
  const LINK_MAP = Object.fromEntries(LINKS.map(l=>[l.key,l]));
  const str = v=>String(v==null?'':v).trim();
  const key = (std,code)=>std+':'+code;
  const clone = o=>JSON.parse(JSON.stringify(o));

  function canonicalUnit(u){
    const s=str(u).toLowerCase().replace(/\s/g,'');
    if(['吨二氧化碳当量','公吨二氧化碳当量','tco2e','tco₂e'].includes(s)) return 'tCO2e';
    if(['吨标准煤','吨标煤','tce'].includes(s)) return 'tce';
    if(['吨','t'].includes(s)) return 't';
    if(['人'].includes(s)) return 'person';
    if(['%','百分比'].includes(s)) return 'percent';
    return str(u);
  }
  function compatible(a,b){ return !str(a)||!str(b)||canonicalUnit(a)===canonicalUnit(b); }
  function yearData(store,year){
    store.years=store.years||{};
    const y=str(year)||str(store.meta&&store.meta.year)||'2025';
    if(!store.years[y]) store.years[y]={values:{}};
    const yd=store.years[y];
    yd.values=yd.values||{}; yd.details=yd.details||{};
    yd.facts=yd.facts||{}; yd.factLinks=yd.factLinks||{};
    yd.factConflicts=yd.factConflicts||[]; yd.factMigration=yd.factMigration||{};
    return yd;
  }
  function fact(store,factId,year){
    const yd=yearData(store,year), d=DEF_MAP[factId];
    if(!yd.facts[factId]) yd.facts[factId]={v:'',t:'',unit:d?d.unit:'',scope:str(store.meta&&store.meta.scope),boundary:d?d.boundary:'',conversion:'',source:'',dept:'',detailFrom:''};
    return yd.facts[factId];
  }
  function mapping(std,code){ return LINK_MAP[key(std,code)]||null; }
  function linkState(store,std,code,year){
    const yd=yearData(store,year), k=key(std,code), m=mapping(std,code);
    if(!m) return null;
    return yd.factLinks[k]||{factId:m.factId,state:'default',confirmed:false};
  }
  function linkInfo(store,std,code,year){
    const m=mapping(std,code); if(!m) return null;
    const st=linkState(store,std,code,year), local=yearData(store,year).values[key(std,code)]||{};
    const detached=st.state==='detached';
    const confirmed=m.mode==='exact'||st.confirmed===true;
    const hasLocal=!!(str(local.v)||str(local.t));
    const active=!detached&&confirmed&&(!hasLocal||st.state==='linked');
    return {mapping:m,state:st,active:active,confirmed:confirmed,detached:detached,hasLocal:hasLocal};
  }
  function migrate(store,year){
    const yd=yearData(store,year);
    DEFS.forEach(d=>{
      if(yd.factMigration[d.id]) return;
      const exact=LINKS.filter(l=>l.factId===d.id&&l.mode==='exact');
      const filled=exact.filter(l=>str((yd.values[l.key]||{}).v));
      const unique=[...new Set(filled.map(l=>str(yd.values[l.key].v)))];
      if(unique.length===1){
        const first=filled[0], val=str(yd.values[first.key].v), f=fact(store,d.id,year);
        if(!str(f.v)){
          f.v=val; f.unit=d.unit; f.scope=f.scope||str(store.meta&&store.meta.scope);
          const im=(store.itemMeta&&store.itemMeta[first.key])||{};
          f.source=f.source||str(im.src); f.dept=f.dept||str(im.dept);
          f.conversion=f.conversion||('由既有 '+first.key+' 填报迁移；未做数值换算');
          if(yd.details[first.key]&&yd.details[first.key].length) f.detailFrom=first.key;
        }
        exact.forEach(l=>{
          const lv=str((yd.values[l.key]||{}).v);
          if(!yd.factLinks[l.key]) yd.factLinks[l.key]=(!lv||lv===str(f.v))
            ? {factId:d.id,state:'linked',confirmed:true,migrated:true}
            : {factId:d.id,state:'detached',confirmed:false,migrated:true,reason:'保留既有不同值'};
        });
      }else if(unique.length>1){
        yd.factConflicts.push({factId:d.id,values:filled.map(l=>({key:l.key,value:str(yd.values[l.key].v)}))});
      }
      yd.factMigration[d.id]=true;
    });
  }
  function effectiveValue(store,std,code,year){
    migrate(store,year);
    const yd=yearData(store,year), local=yd.values[key(std,code)]||{}, info=linkInfo(store,std,code,year);
    if(!info||!info.active) return clone(local);
    const f=fact(store,info.mapping.factId,year), d=DEF_MAP[info.mapping.factId];
    const targetUnit=(typeof STANDARDS!=='undefined'&&STANDARDS[std])
      ? ((STANDARDS[std].topics.flatMap(t=>t.items).find(i=>i.code===code)||{}).unit||d.unit) : d.unit;
    if(!compatible(f.unit,targetUnit)){
      return Object.assign(clone(local),{_factId:d.id,_factError:'单位不一致：源事实为 '+f.unit+'，目标指标为 '+targetUnit+'；未自动带值'});
    }
    return {v:str(f.v),t:str(f.t)||str(local.t),_factId:d.id,_factName:d.name,_factMode:info.mapping.mode,_factUnit:f.unit,_factScope:f.scope,_factBoundary:f.boundary,_factConversion:f.conversion,_factSource:f.source,_factMigrated:!!info.state.migrated};
  }
  function effectiveMeta(store,std,code,year){
    migrate(store,year);
    const im=(store.itemMeta&&store.itemMeta[key(std,code)])||{}, info=linkInfo(store,std,code,year);
    const f=info&&info.active?fact(store,info.mapping.factId,year):{};
    return {dept:str(im.dept)||str(f.dept),src:str(im.src)||str(f.source),localSrc:str(im.src),fact:info&&info.active?f:null,link:info};
  }
  function setLink(store,std,code,year,action){
    const yd=yearData(store,year), m=mapping(std,code); if(!m) return null;
    const k=key(std,code), old=effectiveValue(store,std,code,year), local=yd.values[k]||{};
    if(action==='detach'){
      if(str(old.v)||str(old.t)) yd.values[k]={v:str(old.v),t:str(old.t)};
      yd.factLinks[k]={factId:m.factId,state:'detached',confirmed:false};
    }else if(action==='link'||action==='confirm'){
      yd.factLinks[k]={factId:m.factId,state:'linked',confirmed:true};
      if(!str(local.v)&&!str(local.t)) delete yd.values[k];
    }
    return yd.factLinks[k];
  }
  function mappingsFor(factId){ return LINKS.filter(l=>l.factId===factId); }
  return {DEFS:DEFS,LINKS:LINKS,DEF_MAP:DEF_MAP,key:key,canonicalUnit:canonicalUnit,compatible:compatible,
    yearData:yearData,fact:fact,mapping:mapping,linkInfo:linkInfo,migrate:migrate,effectiveValue:effectiveValue,
    effectiveMeta:effectiveMeta,setLink:setLink,mappingsFor:mappingsFor,clone:clone};
});
