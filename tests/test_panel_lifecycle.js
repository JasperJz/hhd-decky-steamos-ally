// Mount each local panel independently. Closing the Quick Access menu discards
// React hooks, but Decky can still be finishing the previous panel's RPC.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const settings = require('./fixtures/schema.json');
const state = structuredClone(require('./fixtures/state.json'));
const tick = () => new Promise(resolve => setImmediate(resolve));
function gate() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return {promise, release};
}
function find(node, predicate) {
  if (!node || typeof node !== 'object') return;
  if (!Array.isArray(node) && predicate(node)) return node;
  for (const child of Array.isArray(node) ? node : node.children) {
    const item = find(child, predicate);
    if (item) return item;
  }
}

let active;
const React = {
  createElement: (type, props, ...children) => ({type, props: props || {}, children}),
  useState(initial) {
    if (!active) return [initial, () => {}];
    const {slots} = active, index = active.index++;
    if (!(index in slots)) slots[index] = initial;
    return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
  },
  useRef(initial) { return React.useState({current: initial})[0]; },
  useEffect(fn, deps) {
    if (!active) return;
    const {slots} = active, index = active.index++, old = slots[index];
    if (old && deps.every((v, i) => Object.is(v, old.deps[i]))) return;
    old?.cleanup?.();
    slots[index] = {deps, cleanup: fn()};
  }
};
const Decky = new Proxy({definePlugin: fn => fn, staticClasses: {}}, {get: (obj, key) => obj[key] || key});
const timers = new Set();
function flushControls() {
  for (const timer of [...timers]) { timers.delete(timer); timer(); }
}
const saved = {data: {state, settings, hardware:{}}, category:'__hud', uiLanguage:'en'};
const context = {
  DFL:Decky, SP_REACT:React, console, __hhdNativeState:saved,
  setTimeout(fn, ms) { if (ms === 12000) return setTimeout(fn, ms); timers.add(fn); return fn; },
  clearTimeout(id) { if (!timers.delete(id)) clearTimeout(id); }
};
const factory = vm.runInNewContext(fs.readFileSync(__dirname + '/../dist/index.js', 'utf8'), context);
const neutral = {saturation:100, contrast:0, vibrance:0, temperature:0, gamma:0, black:0, gain_r:100, gain_g:100, gain_b:100};
const color = {ok:true, supported:true, enabled:false, color:{...neutral}, ranges:Object.fromEntries(Object.keys(neutral).map(k=>[k, [0, 150]]))};
let fps = true, debug = true, holdHud, holdColor, rejectColor = false;
const hudCalls = [], colorWrites = [];
const plugin = factory({async callPluginMethod(method, args) {
  if (method === 'hud') {
    hudCalls.push(args);
    if (holdHud) { const hold = holdHud; holdHud = null; await hold.promise; }
    if (args.changes?.fps!==undefined) fps = args.changes.fps;
    if (args.changes?.debug!==undefined) debug = args.changes.debug;
    return {success:true, result:{ok:true, enabled:true, selected:{fps,debug},notice:'Long technical note',
      groups:[{title:'FPS',items:[{key:'fps',label:'FPS '+args.locale},{key:'debug',label:'Debug'}]},
              {title:'Other',items:[{key:'version',label:'Version'}]}]}};
  }
  if (method === 'color') {
    if (args.changes || args.preset || args.enabled !== undefined) {
      colorWrites.push(args);
      if (holdColor) { const hold = holdColor; holdColor = null; await hold.promise; }
      if (rejectColor) return {success:true, result:{ok:false, error:'write failed'}};
      if (args.enabled !== undefined) color.enabled = args.enabled;
      if (args.preset === 'native') { color.enabled = false; color.color = {...neutral}; }
      Object.assign(color.color, args.changes);
    }
    return {success:true, result:structuredClone(color)};
  }
  return {success:true, result:{ok:true}};
}});
function mount(category) {
  saved.category = category;
  const component = find(plugin.content.type(), n => typeof n.type === 'function');
  const instance = {slots:[], index:0};
  return {
    render() {
      active = instance; instance.index = 0;
      try { return component.type(component.props); } finally { active = null; }
    },
    unmount() { for (const slot of instance.slots) slot?.cleanup?.(); }
  };
}

async function checkHud() {
  const first = mount('__hud');
  first.render(); await tick();
  const delayed = holdHud = gate();
  find(first.render(), n => n.props.label === 'FPS en').props.onChange(false);
  await tick(); first.unmount();
  const second = mount('__hud');
  second.render(); await tick();
  const callsDuringWrite = hudCalls.length;
  delayed.release(); await tick();
  assert.equal(callsDuringWrite, 2, 'Reload must wait for the in-flight HUD edit');
  assert.equal(find(second.render(), n => n.props.label === 'FPS en').props.checked, false);
  const row=label=>find(second.render(), n=>n.props.label===label);
  assert(!row('Version'));
  assert(!find(second.render(),n=>n.props.description==='Long technical note'));
  const beforeFilter=hudCalls.length;
  row('Show all 3 metrics').props.onChange(true);
  assert(row('Version'));
  row('Show all 3 metrics').props.onChange(false);
  find(second.render(),n=>n.props['data-hhd-hud-help']).props.onClick();
  assert(find(second.render(),n=>n.props.description==='Long technical note'));
  assert.equal(hudCalls.length,beforeFilter,'Filtering and help are local presentation settings');
  assert.equal(row('Debug').props.checked,true,'An enabled extra must remain visible');
  row('Debug').props.onChange(false);await tick();
  assert.equal(row('Debug').props.checked,false,'Keep the focused row when switching off an extra');
  find(second.render(),n=>n.props['data-hhd-hud-reload']).props.onClick();await tick();
  assert.deepEqual(Object.keys(hudCalls.at(-1)),['locale']);
  saved.uiLanguage = 'zh_TW'; second.render(); await tick();
  assert(find(second.render(), n => n.props.label === 'FPS zh_TW'));
  second.unmount();
  console.log('PASS: reopened HUD reads only after the previous edit and follows language changes');
}
async function checkColor() {
  saved.uiLanguage = 'en';
  const first = mount('__screen');
  first.render(); await tick();
  const preset = panel => find(panel.render(), n => n.type === 'DropdownItem').props;
  const slider = panel => find(panel.render(), n => n.props.label === 'Saturation').props;
  assert(find(first.render(),n=>n.props.description==='Off'),'Disabled color must not be labelled pending');
  preset(first).onChange({data:'custom'}); flushControls(); await tick();
  assert.equal(color.enabled, true, 'Custom from native must actually enable the sliders');
  assert.equal(preset(first).selectedOption, 'custom');
  assert.equal(slider(first).disabled, false);
  assert(find(first.render(), n => n.props.label === 'Blue gain'));
  const delayed = holdColor = gate();
  slider(first).onChange(108); flushControls(); await tick();
  slider(first).onChange(115); slider(first).onChange(119); first.unmount();
  const second = mount('__screen');
  second.render(); await tick(); delayed.release(); await tick();
  assert.equal(slider(second).value, 119, 'Reopen must include edits flushed on close');
  assert.equal(colorWrites.at(-1).changes.saturation, 119);
  rejectColor = true; slider(second).onChange(127); flushControls(); await tick();
  assert.equal(slider(second).value, 119);
  assert(find(second.render(), n => n.props.description === 'write failed'), 'Readback must preserve the error');
  rejectColor = false; preset(second).onChange({data:'native'}); flushControls(); await tick();
  assert.equal(preset(second).selectedOption, 'native');
  second.unmount();
  assert.equal(timers.size, 0);
  console.log('PASS: custom color enables controls, retains final edits across remounts and surfaces failures');
}
(async () => {
  try { await checkHud(); await checkColor(); } finally { plugin.onDismount(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
