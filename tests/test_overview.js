// Render the shipped overview with real preferences and isolated hardware data.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const settings = require('./fixtures/schema.json'), state = require('./fixtures/state.json');
const source = fs.readFileSync(__dirname + '/../dist/index.js','utf8');
const sensors = {
  gpu_temp:'65600', cpu_temp:'61300', fan_rpm:['0','3025'], battery_capacity:'0',
  battery_status:'Not charging', charge_limit:'80', ppt_pl1_spl:'15', ppt_pl2_sppt:'17', ppt_fppt:'20'
};
const React = {
  createElement:(type,props,...children)=>({type,props:props||{},children}),
  useState:v=>[v,()=>{}], useEffect:()=>{}, useRef:v=>({current:v})
};
const Decky = new Proxy({definePlugin:f=>f,staticClasses:{}},{get:(obj,key)=>obj[key]||key});
const prefs = new Map();
const storage = {getItem:key=>prefs.get(key),setItem:(key,value)=>prefs.set(key,value)};
const defaults = ['gpu_temp','cpu_temp','ppt_pl1_spl','fan_rpm'];
function mount(hardware=sensors, localStorage=storage, uiLanguage='en') {
  const saved = {data:{state:structuredClone(state),settings,hardware}, category:'__home', uiLanguage};
  const context = {DFL:Decky,SP_REACT:React,console,setTimeout,clearTimeout,localStorage,__hhdNativeState:saved};
  const plugin = vm.runInNewContext(source, context)({callPluginMethod(){assert.fail('No backend calls for display preferences');}});
  const render = () => {
    const nodes = [];
    function collect(n) {
      if (Array.isArray(n)) n.forEach(collect);
      else if (n && typeof n === 'object') { nodes.push(n); collect(n.children); }
    }
    collect(plugin.content.type());
    return nodes;
  };
  const find = predicate => render().find(predicate);
  const keys = () => render().map(n=>n.props['data-hhd-metric']).filter(Boolean);
  const metric = key => find(n=>n.props['data-hhd-metric']===key).children[1].children[0];
  const edit = () => find(n=>n.props['data-hhd-edit']).props.onClick();
  const toggle = key => find(n=>n.props.key==='metric-'+key).children[0].props;
  const back = () => {
    let prevented=false,stopped=false;
    find(n=>n.props.onCancelButton).props.onCancelButton({preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
    assert(prevented&&stopped);
    assert.equal(saved.category,'__home');
    assert.equal(saved.lastModule,'__overview');
  };
  return {saved,find,keys,metric,edit,toggle,back,close:plugin.onDismount};
}
let ui=mount();
assert.deepEqual(ui.keys(),defaults);
assert.equal(ui.metric('gpu_temp'),'66');
assert.equal(ui.metric('cpu_temp'),'61');
assert.equal(ui.metric('fan_rpm'),'0 / 3025');
assert(ui.find(n=>n.props.className==='hhd-note'),'Preset limits must be labelled as potentially stale');
ui.edit();
assert.equal(ui.saved.category,'__overview');
assert.equal(ui.toggle('battery_capacity').disabled,true);
ui.toggle('battery_capacity').onChange(true);
assert.equal(ui.toggle('battery_capacity').checked,false);
ui.toggle('cpu_temp').onChange(false);
ui.toggle('ppt_pl1_spl').onChange(false);
assert.equal(ui.toggle('fan_rpm').disabled,true);
ui.toggle('fan_rpm').onChange(false);
assert.equal(ui.toggle('fan_rpm').checked,true);
ui.toggle('battery_capacity').onChange(true);
ui.toggle('battery_status').onChange(true);
ui.back();
const chosen=['gpu_temp','fan_rpm','battery_capacity','battery_status'];
assert.deepEqual(ui.keys(),chosen);
assert.equal(ui.metric('battery_capacity'),'0');
assert.equal(ui.metric('battery_status'),'Not charging');
assert(!ui.find(n=>n.props.className==='hhd-note'));
ui.close();
ui=mount(sensors,storage,'zh_TW');
assert.deepEqual(ui.keys(),chosen);
assert.equal(ui.metric('battery_status'),'未充電');
ui.edit();
ui.find(n=>n.props['data-hhd-metrics-reset']).props.onClick();ui.back();
assert.deepEqual(ui.keys(),defaults);
ui.close();

for (const bad of ['{','false','["fan_rpm"]','["tdp","tdp"]','["gpu_temp","unknown"]',JSON.stringify([...defaults,'tdp'])]) {
  prefs.set('hhd-decky.metrics.v1',bad);
  ui=mount();
  assert.deepEqual(ui.keys(),defaults);
  ui.close();
}
const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
const powerPrefs={getItem:()=> '["battery_power_mw","battery_minutes"]'};
const onBattery={...sensors,battery_status:'Discharging',battery_power_mw:11944,battery_minutes:122};
ui=mount(onBattery,powerPrefs);
assert.equal(ui.metric('battery_power_mw'),'11.9');
assert.equal(ui.metric('battery_minutes'),'122');
ui.edit();
assert.equal(ui.toggle('battery_power_mw').description,'11.9 W');
assert.equal(ui.toggle('battery_minutes').description,'122 min');
ui.close();
ui=mount({...onBattery,battery_status:'Charging'},powerPrefs,'zh_CN');
assert.equal(ui.metric('battery_power_mw'),'—');
assert.equal(ui.metric('battery_minutes'),'—');
ui.edit();
assert.equal(ui.toggle('battery_minutes').description,'放电时显示');
ui.close();
ui=mount({...onBattery,battery_status:'Full'},{getItem:()=> '["cpu_temp","gpu_temp"]'});
ui.edit();
assert.equal(ui.toggle('battery_power_mw').disabled,false,'Allow configuring discharge metrics while plugged in');
ui.close();
ui=mount({...onBattery,battery_power_mw:'NaN',battery_minutes:65535},powerPrefs);
assert.equal(ui.metric('battery_power_mw'),'—');
assert.equal(ui.metric('battery_minutes'),'—');
ui.close();
ui=mount({charge_limit:'0',battery_capacity:'0'}, {getItem:()=> '["charge_limit","battery_capacity"]'});
assert.equal(ui.metric('charge_limit'),'No limit');
assert.equal(ui.metric('battery_capacity'),'0');
ui.saved.data.state.tdp.battery.charge_limit='p80';
assert.equal(ui.metric('charge_limit'),'—','A stale zero must not look like an active charge limit');
ui.close();
ui=mount({gpu_temp:' ',cpu_temp:true,fan_rpm:[null,0],ppt_pl1_spl:'NaN',battery_capacity:101},blocked);
for(const key of ['gpu_temp','cpu_temp','ppt_pl1_spl'])assert.equal(ui.metric(key),'—');
assert.equal(ui.metric('fan_rpm'),'— / 0');
ui.edit();
ui.toggle('gpu_temp').onChange(false);
assert.equal(ui.toggle('battery_capacity').disabled,true);
assert.equal(ui.toggle('gpu_temp').disabled,true);
ui.toggle('tdp').onChange(true);
ui.back();
assert.equal(ui.metric('tdp'),'15');
assert.deepEqual(ui.keys(),['cpu_temp','ppt_pl1_spl','fan_rpm','tdp']);
ui.close();
console.log('PASS: overview units, 2–4 choices, order, persistence, reset, B navigation and missing sensor handling');
