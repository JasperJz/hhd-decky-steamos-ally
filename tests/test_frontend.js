// Exercises the shipped renderer and its actual callbacks with an isolated React/Decky harness.
// This harness never connects to hardware; live_tests.py verifies the real backend separately.
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const settings=JSON.parse(fs.readFileSync(__dirname+'/fixtures/schema.json','utf8'));
const original=JSON.parse(fs.readFileSync(__dirname+'/fixtures/state.json','utf8'));
const clone=x=>JSON.parse(JSON.stringify(x));
const get=(x,p)=>p.split('.').reduce((v,k)=>v?.[k],x);
function put(x,p,v){const a=p.split('.');let n=x;for(let i=0;i<a.length-1;i++)n=n[a[i]]||(n[a[i]]={});n[a.at(-1)]=v;}
let states=[],refs=[],si=0,ri=0,writes=[];
const snapshot=()=>({ok:true,state:clone(original),settings,sections:{tdp:'TDP',rgb:'RGB',controllers:'控制器',gamemode:'通用',shortcuts:'快捷',hhd:'设置'},hardware:{}});
const R={createElement:(type,props,...children)=>({type,props:props||{},children}),useState:init=>{const i=si++;if(!(i in states))states[i]=init;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef:init=>{const i=ri++;return refs[i]||(refs[i]={current:init});},useEffect:fn=>{fn();}};
const D=new Proxy({definePlugin:fn=>fn,staticClasses:{Title:'title'}},{get:(o,k)=>o[k]||k});
const context={DFL:D,SP_REACT:R,console,Set,Map,Promise,Error,JSON,Math,Number,String,Object,Array,clearTimeout,setInterval,clearInterval,setTimeout:(f,ms)=>setTimeout(f,ms===300||ms===100?0:ms)};
const colorHooks=new Map(),hudCalls=[];let restores=0,unregistered=0;
const register=name=>callback=>{colorHooks.set(name,callback);return {unregister(){unregistered++;}};};
context.SteamClient={UI:{RegisterForStartupFinished:register('startup'),RegisterForUIModeChanged:register('mode')},GameSessions:{RegisterForAppLifetimeNotifications:register('game')},System:{RegisterForOnResumeFromSuspend:register('resume')}};
const factory=vm.runInNewContext(fs.readFileSync(__dirname+'/../dist/index.js','utf8'),context);
const plugin=factory({callPluginMethod:async(method,args)=>{
  if(method==='color_restore'){restores++;return {success:true,result:{ok:true}};}
  if(method==='hud'){
    hudCalls.push(args);
    if(args.changes!==undefined||args.enabled!==undefined)writes.push({hud:args});
    return {success:true,result:{ok:true,enabled:args.enabled??true,notice:'test',selected:{fps:args.changes?.fps??true},groups:[{title:'帧率',items:[{key:'fps',label:'帧率'}]}]}};
  }
  if(method==='snapshot')return {success:true,result:clone(states[0]||snapshot())};
  if(method==='apply'){writes.push(args.changes);const d=clone(states[0]);for(const c of args.changes)put(d.state,c.path,c.value);return {success:true,result:{...d,ok:true}};}
  if(method==='color'){
    if(Object.keys(args).length)writes.push({color:args});
    return {success:true,result:{ok:true,supported:true,enabled:true,applied:true,color:{saturation:120,contrast:10,vibrance:0,temperature:0,gamma:0,black:0,gain_r:100,gain_g:100,gain_b:100},ranges:{saturation:[0,150],contrast:[-20,20],vibrance:[0,40],temperature:[-40,40],gamma:[-20,20],black:[-10,10],gain_r:[80,120],gain_g:[80,120],gain_b:[80,120]}}};
  }
  return {success:true,result:snapshot()};
}});
function render(){si=ri=0;return plugin.content.type();}
function find(n,predicate){if(!n)return null;if(Array.isArray(n)){for(const v of n){let r=find(v,predicate);if(r)return r;}return null;}if(typeof n!=='object')return null;if(predicate(n))return n;return find(n.children,predicate);}
let cases=[];
function walk(n,path='',requirements=[]){
  if(!n||typeof n!=='object')return;
  if((n.tags||[]).some(t=>t==='hidden'||t==='hide'))return;
  if(n.type==='container')Object.entries(n.children||{}).forEach(([k,v])=>walk(v,path+'.'+k,requirements));
  else if(n.type==='mode'){
    cases.push({path:path+'.mode',wrapper:path,node:n,requirements});
    Object.entries(n.modes||{}).forEach(([k,v])=>walk(v,path+'.'+k,[...requirements,[path+'.mode',k]]));
  }else if(['bool','int','multiple','discrete','action'].includes(n.type)&&!path.startsWith('hhd.settings.update_'))cases.push({path,wrapper:path,node:n,requirements});
  else if(!n.type)Object.entries(n).forEach(([k,v])=>walk(v,path?path+'.'+k:k,requirements));
}
walk(settings);
// Controller emulation/calibration is intentionally absent from the streamlined
// frontend. The two hardware lighting controls now live on the RGB page.
cases=cases.filter(c=>!c.path.startsWith('controllers.')||/\.rgb_(boot|charging)$/.test(c.path));
(async()=>{
 await new Promise(r=>setImmediate(r));
 assert.strictEqual(restores,1,'Plugin load must restore saved color without opening QAM');
 for(const name of ['startup','mode','game','resume']){
   const before=restores;colorHooks.get(name)();
   await new Promise(r=>setImmediate(r));
   assert.strictEqual(restores,before+1,'Missing lifecycle restore: '+name);
 }
 const beforeBurst=restores;for(const callback of colorHooks.values())callback();
 await new Promise(r=>setImmediate(r));assert.strictEqual(restores,beforeBurst+1,'Event burst must coalesce');
 const beforeIdle=restores;await new Promise(r=>setTimeout(r,20));assert.strictEqual(restores,beforeIdle,'Idle must not restore');
 // Dispatch Steam's cancel event through the actual page boundary. Without a
 // boundary handler it bubbles to Decky and exits to the list of plugins.
 context.__hhdNativeState.data=snapshot();context.__hhdNativeState.category='rgb';
 states=[];refs=[];
 let navTree=render();
 const boundary=find(navTree,n=>n.type==='Focusable'&&typeof n.props.onCancelButton==='function');
 assert(boundary,'Subpage must catch B before Decky exits to the plugin list');
 let prevented=false,stopped=false;
 boundary.props.onCancelButton({preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
 assert(prevented&&stopped,'Cancel must not reach Decky');
 assert.strictEqual(context.__hhdNativeState.category,'__home');
 states=[];refs=[];navTree=render();
 assert(!find(navTree,n=>n.props.onCancelButton),'Home must retain normal Decky back behavior');
 console.log('PASS: subpage B stays inside plugin; home delegates back to Decky');
 for(const category of ['tdp','__compute','__fans','rgb','__screen','__hud','shortcuts','gamemode','__profiles','hhd','__diagnostics']) {
   context.__hhdNativeState.category=category;states=[];refs=[];
   const page=render();const cancel=find(page,n=>n.type==='Focusable'&&n.props.onCancelButton);
   assert(cancel,'Missing return boundary: '+category);
   prevented=stopped=false;
   cancel.props.onCancelButton({preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
   assert(prevented&&stopped,category);assert.strictEqual(context.__hhdNativeState.category,'__home');
 }
 console.log('PASS: all 11 subpages consume cancel before leaving Decky');
 for(const c of cases){
  states=[];refs=[];states[0]=snapshot();states[3]=c.path.startsWith('controllers.')?'rgb':c.path.startsWith('tdp.asus.fan')?'__fans':c.path.startsWith('tdp.amd_energy')?'__compute':c.path.split('.')[0];states[4]=true;
  for(const [p,v] of c.requirements)put(states[0].state,p,v);
  Object.assign(context.__hhdNativeState,{data:states[0],category:states[3],advanced:true,armed:'',busy:false});
  let tree=render(),row=find(tree,n=>n.props.key===c.wrapper);assert(row,'Missing UI control '+c.path);
  let control=find(row,n=>['ToggleField','SliderField','DropdownItem','DialogButton'].includes(n.type));assert(control,'Missing interactive field '+c.path);
  let value;
  if(c.node.type==='bool')value=!get(states[0].state,c.path);
  else if(c.node.type==='int')value=c.node.min;
  else if(c.node.type==='discrete')value=c.node.options[0];
  else if(c.node.type==='mode')value=Object.keys(c.node.modes)[0];
  else if(c.node.type==='multiple')value=Object.keys(c.node.options)[0];
  else value=true;
  const before=writes.length;
  if(c.node.type==='action'){
   control.props.onClick();assert.strictEqual(writes.length,before,'Action executed before confirmation');
   tree=render();row=find(tree,n=>n.props.key===c.wrapper);control=find(row,n=>n.type==='DialogButton');control.props.onClick();
  }else control.props.onChange(control.type==='DropdownItem'?{data:value}:value);
  await new Promise(r=>setTimeout(r,8));
  assert.strictEqual(writes.length,before+1,'No dispatched write '+c.path);
  const result=writes.at(-1).find(w=>w.path===c.path);assert(result);assert.strictEqual(result.value,value);
 }
 console.log('PASS: rendered and exercised '+cases.length+' native control callbacks across all mode branches');
 assert(cases.some(c=>c.path==='controllers.rog_ally.rgb_boot'));
 assert(cases.some(c=>c.path==='controllers.rog_ally.rgb_charging'));
 console.log('PASS: advanced boot/charging RGB controls present; actions require confirmation');
 context.__hhdNativeState.category='__home';states=[];refs=[];let tree=render();
 assert(!find(tree,n=>n.type==='DropdownItem'&&n.props.label==='设置分类'));
 let rgb=find(tree,n=>n.props['data-hhd-module']==='rgb');assert(rgb);rgb.props.onClick();states=[];refs=[];tree=render();assert.strictEqual(states[3],'rgb','Category lost after remount');
 const back=find(tree,n=>n.type==='DialogButton'&&n.props['data-hhd-back']);assert(back);back.props.onClick();
 states=[];refs=[];tree=render();assert.strictEqual(states[3],'__home');
 for(const id of ['tdp','__compute','__fans','rgb','__screen','__hud','shortcuts','gamemode','__profiles','hhd','__diagnostics'])assert(find(tree,n=>n.props['data-hhd-module']===id),id);
 assert(!find(tree,n=>n.props['data-hhd-module']==='controllers'));
 // Groups follow hhd.settings.language: fixture is 'system' (no navigator in this VM → en); switching to zh_CN must localize.
 assert(find(tree,n=>n.type==='Focusable'&&n.props['data-hhd-grid']==='Performance & battery'),'system locale falls back to English group titles');
 const savedLang=get(context.__hhdNativeState.data.state,'hhd.settings.language');put(context.__hhdNativeState.data.state,'hhd.settings.language','zh_CN');states=[];refs=[];tree=render();
 for(const title of ['性能与续航','画面与灯光','操作与管理','维护'])assert(find(tree,n=>n.type==='Focusable'&&n.props['data-hhd-grid']===title),'zh_CN group title: '+title);
 put(context.__hhdNativeState.data.state,'hhd.settings.language',savedLang);states=[];refs=[];tree=render();
 context.__hhdNativeState.data.hardware.gpu_temp='65000';states=[];refs=[];tree=render();
 assert(find(tree,n=>n.props['data-hhd-temperature']&&n.children.includes('65')),'sysfs temperature must be converted from millidegrees');
 // P0-F1: the home mode pill must be a real button that opens the TDP page.
 const savedMode=get(context.__hhdNativeState.data.state,'tdp.asus.tdp_v2.mode'),savedPl1=context.__hhdNativeState.data.hardware.ppt_pl1_spl;
 put(context.__hhdNativeState.data.state,'tdp.asus.tdp_v2.mode','custom');
 states=[];refs=[];tree=render();
 const pill=find(tree,n=>n.type==='DialogButton'&&n.props['data-hhd-mode']!==undefined);assert(pill,'Home mode pill must be clickable');
 assert.strictEqual(pill.props['data-hhd-mode'],'custom','Pill must expose the current tdp_v2 mode');
 pill.props.onClick();states=[];refs=[];tree=render();assert.strictEqual(states[3],'tdp','Pill must navigate to the TDP page');
 // P0-F4: show the custom target or preset name, never a stale PL1 value.
 context.__hhdNativeState.category='__home';states=[];refs=[];tree=render();
 const customTarget=get(context.__hhdNativeState.data.state,'tdp.asus.tdp_v2.custom.tdp');
 let watts=find(tree,n=>n.props['data-hhd-watts']);assert(watts,'Headline wattage must declare its source');
 assert.strictEqual(watts.props['data-hhd-watts'],'custom');assert(watts.children.includes(String(customTarget)),'Headline must show custom.tdp ('+customTarget+'), not the PL1 readback');assert(find(watts.children,n=>n&&n.type==='small'&&n.children.includes('W')),'Custom mode carries the W unit');
 put(context.__hhdNativeState.data.state,'tdp.asus.tdp_v2.mode','balanced');context.__hhdNativeState.data.hardware.ppt_pl1_spl='12';
 states=[];refs=[];tree=render();watts=find(tree,n=>n.props['data-hhd-watts']);
 const presetLabel=find(tree,n=>n.type==='DialogButton'&&n.props['data-hhd-mode']==='balanced').children[0];
 assert.strictEqual(watts.props['data-hhd-watts'],'preset');assert(watts.children.includes(presetLabel),'Preset mode must show the preset name ('+presetLabel+'), not the frozen PL1 readback');assert(!watts.children.includes('12'),'Preset mode must not present PL1 as the headline number');assert(!find(watts.children,n=>n&&n.type==='small'),'Preset headline carries no W unit');
 put(context.__hhdNativeState.data.state,'tdp.asus.tdp_v2.mode',savedMode);context.__hhdNativeState.data.hardware.ppt_pl1_spl=savedPl1;
 // Both the power and shortcut pages have controls gated in code, outside schema tags.
 const advancedToggle=tree=>find(tree,n=>n.type==='ToggleField'&&['高级选项','進階選項','Advanced'].includes(n.props.label));
 for(const [category,expected] of [['tdp',true],['hhd',true],['__compute',false],['__fans',false],['rgb',false],['shortcuts',true],['gamemode',false]]) {
   context.__hhdNativeState.category=category;states=[];refs=[];tree=render();
   assert.strictEqual(!!advancedToggle(tree),expected,'Advanced toggle presence wrong on '+category);
 }
 console.log('PASS: clickable mode pill, source-labelled headline wattage and relevant advanced toggles');
 context.__hhdNativeState.category='shortcuts';context.__hhdNativeState.advanced=false;states=[];refs=[];tree=render();
 assert(!find(tree,n=>n.props.key==='shortcuts.controller.xbox_y'));
 advancedToggle(tree).props.onChange(true);tree=render();
 for(const path of ['shortcuts.controller.xbox_y','shortcuts.controller.allow_select'])
   assert(find(tree,n=>n.props.key===path),'Shortcut must be reachable from its own page: '+path);
 advancedToggle(tree).props.onChange(false);tree=render();
 assert(!find(tree,n=>n.props.key==='shortcuts.controller.xbox_y'));
 const swipe=find(tree,n=>n.props.key==='shortcuts.touchscreen.bottom');assert(swipe,'Swipe-up keyboard control must remain');
 const swipeControl=find(swipe,n=>n.type==='DropdownItem');assert(swipeControl.props.rgOptions.some(o=>o.data==='keyboard'));
 swipeControl.props.onChange({data:'keyboard'});await new Promise(r=>setTimeout(r,8));
 assert(writes.at(-1).some(c=>c.path==='shortcuts.touchscreen.bottom'&&c.value==='keyboard'));
 context.__hhdNativeState.category='rgb';context.__hhdNativeState.advanced=false;states=[];refs=[];tree=render();
 for(const key of ['rgb_boot','rgb_charging'])assert(find(tree,n=>n.props.key==='controllers.rog_ally.'+key));
 assert(!find(tree,n=>n.props.key==='controllers.rog_ally.controller_mode'));
 console.log('PASS: grouped home, removed input UI, migrated lighting and preserved swipe keyboard dispatch');
 console.log('PASS: button navigation, all modules, back and category persistence');
 context.__hhdNativeState.category='__profiles';states=[];refs=[];tree=render();
 const nameInput=find(tree,n=>n.type==='TextField');assert(nameInput);
 nameInput.props.onChange({currentTarget:{value:'Regression Profile'}});
 tree=render();assert.strictEqual(context.__hhdNativeState.name,'Regression Profile');
 assert(find(tree,n=>n.type==='DialogButton'&&n.children.some(c=>['保存当前设置','儲存目前設定','Save current setup'].includes(c))));
 console.log('PASS: native TextField change event keeps profile name a string');
 // The local preference must never submit a daemon language change.
 const preferences=new Map();
 context.localStorage={getItem:key=>preferences.get(key),setItem:(key,value)=>preferences.set(key,value)};
 context.navigator={language:'zh-HK'};
 context.__hhdNativeState.category='hhd';
 put(context.__hhdNativeState.data.state,'hhd.settings.language','system');
 const languageDropdown=()=>find(find(render(),n=>n.props.key==='plugin-language'),n=>n.type==='DropdownItem');
 states=[];refs=[];
 const writesBeforeLanguage=writes.length;
 assert.strictEqual(languageDropdown().props.label,'外掛介面語言');
 languageDropdown().props.onChange({data:'en'});
 assert.strictEqual(languageDropdown().props.label,'Plugin language');
 assert.strictEqual(languageDropdown().props.selectedOption,'en');
 assert.strictEqual(preferences.get('hhd-decky.uiLanguage'),'en');
 assert.strictEqual(get(context.__hhdNativeState.data.state,'hhd.settings.language'),'system');
 // A fresh plugin context cannot rely on the old in-memory selection.
 function coldStartLanguage(storage) {
   const cold={DFL:D,SP_REACT:{...R,useState:v=>[v,()=>{}],useRef:v=>({current:v}),useEffect:()=>{}},
     navigator:context.navigator,localStorage:storage,console,setTimeout,clearTimeout,
     __hhdNativeState:{data:snapshot(),category:'hhd',name:'Test'}};
   const fresh=vm.runInNewContext(fs.readFileSync(__dirname+'/../dist/index.js','utf8'),cold)(
     {callPluginMethod:async()=>({success:true,result:{ok:true}})});
   const row=find(fresh.content.type(),n=>n.props.key==='plugin-language');
   fresh.onDismount();
   return find(row,n=>n.type==='DropdownItem').props;
 }
 assert.strictEqual(coldStartLanguage(context.localStorage).selectedOption,'en');
 assert.strictEqual(coldStartLanguage({getItem:()=> 'invalid'}).selectedOption,'auto');
 assert.strictEqual(coldStartLanguage({getItem:()=>{throw Error('Blocked');}}).label,'外掛介面語言');
 languageDropdown().props.onChange({data:'auto'});
 assert.strictEqual(languageDropdown().props.label,'外掛介面語言');
 context.localStorage.setItem=()=>{throw Error('Storage disabled');};
 languageDropdown().props.onChange({data:'zh_CN'});
 states=[];refs=[];
 assert.strictEqual(languageDropdown().props.label,'插件界面语言');
 languageDropdown().props.onChange({data:'auto'});
 await new Promise(r=>setTimeout(r,8));
 assert.strictEqual(writes.length,writesBeforeLanguage);
 console.log('PASS: plugin language follows Steam, persists locally and works with storage blocked');
 context.__hhdNativeState.category='__screen';states=[];refs=[];states[0]=snapshot();
 tree=render();const panel=find(tree,n=>typeof n.type==='function'&&n.type.name==='ColorPanel');assert(panel,'Screen color page missing');
 states=[];refs=[];let mounted=false;R.useEffect=fn=>{if(!mounted){mounted=true;fn();}};
 function renderColor(){si=ri=0;return panel.type();}
 renderColor();await new Promise(r=>setTimeout(r,8));tree=renderColor();
 const preset=find(tree,n=>n.type==='DropdownItem'&&['预设','預設','Preset'].includes(n.props.label));assert(preset);preset.props.onChange({data:'natural'});
 await new Promise(r=>setTimeout(r,8));assert.strictEqual(writes.at(-1).color.preset,'natural');
 tree=renderColor();const slider=find(tree,n=>n.type==='SliderField'&&['饱和度','飽和度','Saturation'].includes(n.props.label));assert(slider);
 const initial=writes.length;slider.props.onChange(115);slider.props.onChange(118);
 await new Promise(r=>setTimeout(r,8));assert.strictEqual(writes.length,initial+1);assert.strictEqual(writes.at(-1).color.changes.saturation,118);
 console.log('PASS: screen-color page presets and debounced slider callbacks');
 context.__hhdNativeState.category='__hud';states=[];refs=[];states[0]=snapshot();
 tree=render();const hudPanel=find(tree,n=>typeof n.type==='function'&&n.type.name==='HudPanel');assert(hudPanel);
 states=[];refs=[];mounted=false;
 function renderHud(){si=ri=0;return hudPanel.type();}
 renderHud();await new Promise(r=>setTimeout(r,8));tree=renderHud();
 assert.strictEqual(hudCalls.at(-1).locale,'zh_TW','HUD must follow the resolved webview language');
 const fpsToggle=find(tree,n=>n.type==='ToggleField'&&n.props.label==='帧率');assert(fpsToggle);fpsToggle.props.onChange(false);
 await new Promise(r=>setTimeout(r,8));assert.strictEqual(writes.at(-1).hud.changes.fps,false);
 tree=renderHud();assert.strictEqual(find(tree,n=>n.type==='ToggleField'&&n.props.label==='帧率').props.checked,false);
 const visibility=find(tree,n=>n.type==='ToggleField'&&['显示性能监控','顯示效能監控','Show performance overlay'].includes(n.props.label));visibility.props.onChange(false);
 await new Promise(r=>setTimeout(r,8));assert.strictEqual(writes.at(-1).hud.enabled,false);
 assert(hudCalls.every(args=>args.locale==='zh_TW'),'HUD edits must retain the language of the panel');
 console.log('PASS: HUD module toggles dispatch, readback and visibility');
 plugin.onDismount();assert.strictEqual(unregistered,4);
 const beforeUnload=restores;for(const callback of colorHooks.values())callback();
 await new Promise(r=>setImmediate(r));assert.strictEqual(restores,beforeUnload);
 console.log('PASS: event-driven color restore, event coalescing, idle and hook cleanup');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
