// Run the shipped plugin with effect dependencies, cleanup and a controlled clock.
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const settings=JSON.parse(fs.readFileSync(__dirname+'/fixtures/schema.json','utf8'));
const state=JSON.parse(fs.readFileSync(__dirname+'/fixtures/state.json','utf8'));
const clone=x=>JSON.parse(JSON.stringify(x));
const initial={ok:true,state,settings,hardware:{ppt_pl1_spl:'15',gpu_temp:'65000'},sections:{}};
let slots=[],refs=[],effects=[],pending=[],si=0,ri=0,ei=0,dataUpdates=0,requests=0;
const intervals=new Set(),writes=new Set(),profileActions=[],profileSaves=[],saveConfirmations=[];
let remote=clone(initial),nextSnapshot,nextWrite,writeError='';
function holdNextSnapshot(){
 let finish;
 nextSnapshot=new Promise(resolve=>{finish=resolve;});
 return finish;
}
function schedule(fn,ms){
 if(ms!==300&&ms!==100)return setTimeout(fn,ms);
 const timer={fn};writes.add(timer);return timer;
}
function cancel(timer){if(!writes.delete(timer))clearTimeout(timer);}
async function flushWrites(){
 assert.strictEqual(writes.size,1,'Expect one debounced write');
 for(const timer of [...writes]){writes.delete(timer);await timer.fn();}
}
const R={
 createElement:(type,props,...children)=>({type,props:props||{},children}),
 useState:value=>{const i=si++;if(!(i in slots))slots[i]=value;return [slots[i],next=>{if(i===0&&slots[i]!==next)dataUpdates++;slots[i]=next;}];},
 useRef:value=>refs[ri++]||(refs[ri-1]={current:value}),
 useEffect:(fn,deps)=>{const i=ei++;const previous=effects[i];if(!previous||deps.some((d,k)=>!Object.is(d,previous.deps[k])))pending.push(()=>{previous?.cleanup?.();effects[i]={deps,cleanup:fn()};});}
};
const D=new Proxy({definePlugin:fn=>fn,staticClasses:{}},{get:(o,k)=>o[k]||k});
const context={DFL:D,SP_REACT:R,console,setTimeout:schedule,clearTimeout:cancel,setInterval:(fn,ms)=>{const timer={fn,ms};intervals.add(timer);return timer;},clearInterval:timer=>intervals.delete(timer),__hhdNativeState:{data:initial,category:'__home',advanced:false,error:'',status:'已连接',armed:'',busy:false,profiles:[],profile:'',name:'Test'}};
const factory=vm.runInNewContext(fs.readFileSync(__dirname+'/../dist/index.js','utf8'),context);
const plugin=factory({callPluginMethod:async(method,args)=>{
 if(method==='snapshot'){
   requests++;const result={...clone(remote),time:requests};
   if(args.known_version===state.version){delete result.settings;delete result.sections;}
   if(nextSnapshot){
     const gate=nextSnapshot;nextSnapshot=null;
     const error=await gate;if(error)throw Error(error);
   }
   return {success:true,result};
 }
 if(method==='apply'){
   if(writeError)return {success:true,result:{ok:false,error:writeError}};
   if(nextWrite){const gate=nextWrite;nextWrite=null;await gate;}
   for(const {path,value} of args.changes){
     const keys=path.split('.'),key=keys.pop();
     keys.reduce((obj,k)=>obj[k],remote.state)[key]=value;
   }
   return {success:true,result:clone(remote)};
 }
 if(method==='profiles'){
   if(args.operation)profileActions.push([args.operation,args.name]);
   if(args.operation==='set'){profileSaves.push(clone(args.state));saveConfirmations.push(args.confirmed);}
   if(args.operation==='apply')remote.state.tdp.asus.tdp_v2.custom.tdp=21;
   return {success:true,result:{ok:true,result:['A','B']}};
 }
 return {success:true,result:{ok:true}};
}});
function render(){si=ri=ei=0;const tree=plugin.content.type();for(const run of pending.splice(0))run();return tree;}
function find(n,p){if(Array.isArray(n)){for(const c of n){const found=find(c,p);if(found)return found;}}else if(n&&typeof n==='object'){if(p(n))return n;return find(n.children,p);}return null;}
const settle=()=>new Promise(r=>setImmediate(r));
async function tick(){for(const {fn} of intervals)fn();await settle();}
function unmount(){
 for(const effect of effects)effect?.cleanup?.();
 slots=[];refs=[];effects=[];
}
(async()=>{
 let tree=render();await settle();assert.strictEqual(requests,1);
 assert.deepStrictEqual([...intervals].map(i=>i.ms),[4000]);
 for(let i=0;i<120;i++)await tick();
 assert.strictEqual(requests,121);assert.strictEqual(dataUpdates,0,'Unchanged snapshots must not publish data, even when backend time changes');
 console.log('PASS: 120 unchanged polls -> 0 data publications (previous behavior: 120)');
 remote.hardware.gpu_temp='66000';await tick();assert.strictEqual(dataUpdates,1);
 remote.state.hhd.settings.rgb=!remote.state.hhd.settings.rgb;await tick();assert.strictEqual(dataUpdates,2);
 assert(context.__hhdNativeState.data.settings,'Incremental snapshots must preserve schema');
 for(const id of ['__screen','__hud','__profiles']){
   context.__hhdNativeState.category='__home';slots[3]='__home';tree=render();
   find(tree,n=>n.props['data-hhd-module']===id).props.onClick();render();
   if(id!=='__profiles')assert(!find(render(),n=>n.props.key==='refresh'),'A local panel cannot be refreshed by an HHD snapshot');
   assert.strictEqual(intervals.size,0,'Paused pages should cancel the timer on '+id);
   const before=requests;for(let i=0;i<15;i++)await tick();
   assert.strictEqual(requests,before,'Unrelated HHD polling on '+id);
 }
 console.log('PASS: color/HUD/profile pages -> 0 periodic HHD snapshots (previous behavior: 15 per minute each)');
 for(const id of ['rgb','shortcuts','gamemode','hhd','tdp','__compute','__fans','__diagnostics','__overview']){
   context.__hhdNativeState.category='__home';slots[3]='__home';tree=render();
   const control=find(tree,n=>id==='__overview'?n.props['data-hhd-edit']:n.props['data-hhd-module']===id);
   control.props.onClick();render();
   const delay=['rgb','shortcuts','gamemode','hhd'].includes(id)?12000:4000;
   assert.deepStrictEqual([...intervals].map(i=>i.ms),[delay],'Wrong interval on '+id);
   const before=requests;
   for(let i=0;i<60000/delay;i++)await tick();
   assert.strictEqual(requests-before,delay===12000?5:15);
 }
 console.log('PASS: one timer on live pages, five reads per minute on settings pages, no timer on local panels');
 context.__hhdNativeState.category='__home';slots[3]='__home';render();await tick();
 assert.strictEqual(dataUpdates,2,'Returning home must resume polling without redundant publication');
 const saved=context.__hhdNativeState,watts=()=>saved.data.state.tdp.asus.tdp_v2.custom.tdp;
 find(render(),n=>n.props['data-hhd-module']==='tdp').props.onClick();
 const adjust=value=>find(render(),n=>n.type==='SliderField'&&n.props.valueSuffix===' W').props.onChange(value);
 const stale=holdNextSnapshot(),previousData=saved.data;await tick();
 adjust(16);adjust(17);await flushWrites();
 assert.strictEqual(previousData.state.tdp.asus.tdp_v2.mode,'balanced','Editing TDP must leave the previous snapshot intact');
 assert.strictEqual(remote.state.tdp.asus.tdp_v2.custom.tdp,17);
 stale();await settle();
 assert.strictEqual(watts(),17,'A delayed poll must not roll back an acknowledged write');
 const staleFailure=holdNextSnapshot();await tick();
 adjust(18);await flushWrites();staleFailure('old snapshot failed');await settle();
 assert.strictEqual(saved.error,'','An old poll failure must not taint a successful write');
 const staleSuccess=holdNextSnapshot();await tick();
 writeError='write rejected';adjust(19);await flushWrites();staleSuccess();await settle();
 assert.strictEqual(saved.error,writeError,'An old poll must not clear a write error');
 writeError='';await tick();assert.strictEqual(watts(),18);assert.strictEqual(saved.error,'');
 console.log('PASS: late polls cannot revert writes, erase write errors or surface outdated failures');

 let finishWrite;
 nextWrite=new Promise(resolve=>{finishWrite=resolve;});
 adjust(19);const inFlight=flushWrites();
 adjust(20);finishWrite();await inFlight;
 assert.strictEqual(watts(),20,'A write response must retain later slider edits');
 assert.strictEqual(writes.size,1,'The follow-up write must replace the slider timer');
 await flushWrites();assert.strictEqual(remote.state.tdp.asus.tdp_v2.custom.tdp,20);
 console.log('PASS: edits during an in-flight write survive and schedule one follow-up');

 adjust(25);
 const mode=find(render(),n=>n.type==='DropdownItem'&&n.props.rgOptions.some(o=>o.data==='quiet'));
 assert(mode,'Power mode must be available without enabling advanced options');
 mode.props.onChange({data:'quiet'});await flushWrites();
 assert.strictEqual(remote.state.tdp.asus.tdp_v2.mode,'quiet');
 assert.strictEqual(remote.state.tdp.asus.tdp_v2.custom.tdp,20,'An unsent target must not override a later preset');
 assert.strictEqual(watts(),20);
 console.log('PASS: choosing a preset cancels unsent wattage edits');

 const preApply=holdNextSnapshot();await tick();
 find(render(),n=>n.props['data-hhd-back']).props.onClick();
 find(render(),n=>n.props['data-hhd-module']==='__profiles').props.onClick();render();await settle();
 const profilePanel=()=>find(render(),n=>n.props.key==='profiles');
 const choose=name=>find(profilePanel(),n=>n.type==='DropdownItem').props.onChange({data:name});
 const press=index=>profilePanel().children.filter(n=>n?.type==='DialogButton').at(index).props.onClick();
 assert.strictEqual(profilePanel().children.filter(n=>n?.type==='DialogButton').length,1,'Without a selection only save should be offered');
 choose('A');await press(1);choose('B');await press(1);
 assert.deepStrictEqual(profileActions,[],'Changing profiles must disarm a pending delete');
 await press(0);
 const readback=holdNextSnapshot(),applying=press(0);await settle();
 const busyDuringRead=saved.busy;
 unmount();render();await settle();
 preApply();await settle();readback();await applying;
 assert(busyDuringRead,'Profile controls must stay disabled until readback completes');
 assert.strictEqual(saved.busy,false);
 assert.deepStrictEqual(profileActions,[['apply','B']]);
 assert.strictEqual(watts(),21,'Applying a profile needs a fresh read even if a poll is pending');
 console.log('PASS: profile confirmation follows the target and apply always gets fresh readback');

 // The profile page intentionally does not poll. A previously cached value
 // or an older mount's delayed response must never become the saved profile.
 unmount();
 const oldProfileRead=holdNextSnapshot();render();await settle();
 remote.state.tdp.asus.tdp_v2.custom.tdp=22;
 await press(-1);
 assert.strictEqual(profileSaves.length,1);
 assert.strictEqual(profileSaves[0].tdp.asus.tdp_v2.custom.tdp,22,'Save needs a fresh HHD state');
 oldProfileRead();await settle();assert.strictEqual(watts(),22);
 const failedSaveRead=holdNextSnapshot(),saving=press(-1);await settle();
 failedSaveRead('no fresh state');await saving;
 assert.strictEqual(profileSaves.length,1,'A failed read must not overwrite the saved profile');
 assert.strictEqual(saved.error,'no fresh state');
 assert.strictEqual(saved.busy,false);
 await find(render(),n=>n.props.key==='retry').props.onClick();
 assert.strictEqual(saved.error,'');
 console.log('PASS: profile save reads the live state and aborts on read failure');
 const name=value=>find(profilePanel(),n=>n.type==='TextField').props.onChange(value);
 name('A');await press(-1);
 assert.strictEqual(profileSaves.length,1,'A duplicate name must not overwrite on first click');
 name('B');await press(-1);
 assert.strictEqual(profileSaves.length,1,'Editing the profile name must cancel overwrite confirmation');
 await press(-1);
 assert.deepStrictEqual(saveConfirmations,[false,true]);
 assert.deepStrictEqual(profileActions.at(-1),['set','B']);
 console.log('PASS: overwrite confirmation is scoped to the existing name');

 find(render(),n=>n.props['data-hhd-back']).props.onClick();render();
 const previousMount=holdNextSnapshot();await tick();
 unmount();
 remote.hardware.gpu_temp='73000';
 const newMount=holdNextSnapshot(),beforeRemount=requests;render();await settle();
 assert.strictEqual(requests,beforeRemount+1,'A prior mount must not block a new snapshot');
 previousMount('previous mount failed');await settle();await tick();
 assert.strictEqual(saved.error,'');assert.strictEqual(requests,beforeRemount+1,'The old request must not release the new read lock');
 newMount();await settle();assert.strictEqual(saved.data.hardware.gpu_temp,'73000');
 unmount();
 const before=requests;await tick();assert.strictEqual(requests,before);assert.strictEqual(intervals.size,0);
 plugin.onDismount();
 console.log('PASS: actual hardware/state changes publish; schema survives; polling resumes and cleans up');
})().catch(e=>{console.error(e);process.exitCode=1;});
