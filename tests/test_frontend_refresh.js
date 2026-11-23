// Run the shipped plugin with effect dependencies, cleanup and a controlled clock.
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const settings=JSON.parse(fs.readFileSync(__dirname+'/fixtures/schema.json','utf8'));
const state=JSON.parse(fs.readFileSync(__dirname+'/fixtures/state.json','utf8'));
const clone=x=>JSON.parse(JSON.stringify(x));
const initial={ok:true,state,settings,hardware:{ppt_pl1_spl:'15',gpu_temp:'65000'},sections:{}};
let slots=[],refs=[],effects=[],pending=[],si=0,ri=0,ei=0,dataUpdates=0,requests=0;
const intervals=new Set();
let remote=clone(initial);
const R={
 createElement:(type,props,...children)=>({type,props:props||{},children}),
 useState:value=>{const i=si++;if(!(i in slots))slots[i]=value;return [slots[i],next=>{if(i===0&&slots[i]!==next)dataUpdates++;slots[i]=next;}];},
 useRef:value=>refs[ri++]||(refs[ri-1]={current:value}),
 useEffect:(fn,deps)=>{const i=ei++;const previous=effects[i];if(!previous||deps.some((d,k)=>!Object.is(d,previous.deps[k])))pending.push(()=>{previous?.cleanup?.();effects[i]={deps,cleanup:fn()};});}
};
const D=new Proxy({definePlugin:fn=>fn,staticClasses:{}},{get:(o,k)=>o[k]||k});
const context={DFL:D,SP_REACT:R,console,setTimeout,clearTimeout,setInterval:fn=>{intervals.add(fn);return fn;},clearInterval:fn=>intervals.delete(fn),__hhdNativeState:{data:initial,category:'__home',advanced:false,error:'',status:'已连接',armed:'',busy:false,profiles:[],profile:'',name:'Test'}};
const factory=vm.runInNewContext(fs.readFileSync(__dirname+'/../dist/index.js','utf8'),context);
const plugin=factory({callPluginMethod:async(method,args)=>{
 if(method==='snapshot'){
   requests++;const result={...clone(remote),time:requests};
   if(args.known_version===state.version){delete result.settings;delete result.sections;}
   return {success:true,result};
 }
 return {success:true,result:{ok:true}};
}});
function render(){si=ri=ei=0;const tree=plugin.content.type();for(const run of pending.splice(0))run();return tree;}
function find(n,p){if(Array.isArray(n)){for(const c of n){const found=find(c,p);if(found)return found;}}else if(n&&typeof n==='object'){if(p(n))return n;return find(n.children,p);}return null;}
const settle=()=>new Promise(r=>setImmediate(r));
async function tick(){for(const fn of intervals)fn();await settle();}
(async()=>{
 let tree=render();await settle();assert.strictEqual(requests,1);
 for(let i=0;i<120;i++)await tick();
 assert.strictEqual(requests,121);assert.strictEqual(dataUpdates,0,'Unchanged snapshots must not publish data, even when backend time changes');
 console.log('PASS: 120 unchanged polls -> 0 data publications (previous behavior: 120)');
 remote.hardware.gpu_temp='66000';await tick();assert.strictEqual(dataUpdates,1);
 remote.state.hhd.settings.rgb=!remote.state.hhd.settings.rgb;await tick();assert.strictEqual(dataUpdates,2);
 assert(context.__hhdNativeState.data.settings,'Incremental snapshots must preserve schema');
 for(const id of ['__screen','__hud','__profiles']){
   context.__hhdNativeState.category='__home';slots[3]='__home';tree=render();
   find(tree,n=>n.props['data-hhd-module']===id).props.onClick();render();
   const before=requests;for(let i=0;i<15;i++)await tick();
   assert.strictEqual(requests,before,'Unrelated HHD polling on '+id);
 }
 console.log('PASS: color/HUD/profile pages -> 0 periodic HHD snapshots (previous behavior: 15 per minute each)');
 context.__hhdNativeState.category='__home';slots[3]='__home';render();await tick();
 assert.strictEqual(dataUpdates,2,'Returning home must resume polling without redundant publication');
 for(const effect of effects)effect?.cleanup?.();
 const before=requests;await tick();assert.strictEqual(requests,before);assert.strictEqual(intervals.size,0);
 plugin.onDismount();
 console.log('PASS: actual hardware/state changes publish; schema survives; polling resumes and cleans up');
})().catch(e=>{console.error(e);process.exitCode=1;});
