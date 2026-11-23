// Render the actual home component/CSS with lightweight Decky stand-ins.
// This checks card layout, not Steam's native controls or gamepad navigation.
const fs=require('fs'),path=require('path'),vm=require('vm');
const root=path.resolve(__dirname,'..'),out=path.join(root,'artifacts');
const data={ok:true,settings:JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/schema.json'),'utf8')),state:JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/state.json'),'utf8')),hardware:{ppt_pl1_spl:'15',gpu_temp:'65000'}};
const R={createElement:(type,props,...children)=>({type,props:props||{},children}),useState:x=>[x,()=>{}],useEffect:()=>{},useRef:x=>({current:x})};
const D=new Proxy({definePlugin:f=>f,staticClasses:{}},{get:(o,k)=>o[k]||k});
const plugin=vm.runInNewContext(fs.readFileSync(path.join(root,'index.js'),'utf8'),{DFL:D,SP_REACT:R,console,setTimeout,clearTimeout,__hhdNativeState:{data,category:'__home',error:'',status:'已连接',advanced:false,profiles:[],name:'Test'}})({callPluginMethod:async()=>({success:true,result:{ok:true}})});
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
function html(n){
 if(n==null||n===false)return '';if(Array.isArray(n))return n.map(html).join('');if(typeof n!=='object')return escape(n);
 if(typeof n.type==='function')return html(n.type(n.props));
 const tag={Focusable:'div',DialogButton:'button'}[n.type]||n.type;
 if(n.type==='DialogButton')n.props={...n.props,className:(n.props.className||'')+' DialogButton cXzBZxhPBl7fZs9LODEnc'};
 const attrs=Object.entries(n.props).filter(([k,v])=>!['key','ref','children','style'].includes(k)&&!k.startsWith('on')&&v!=null).map(([k,v])=>' '+({className:'class',strokeWidth:'stroke-width',strokeLinecap:'stroke-linecap',strokeLinejoin:'stroke-linejoin'}[k]||k)+'="'+escape(v)+'"').join('');
 return '<'+tag+attrs+'>'+html(n.children)+'</'+tag+'>';
}
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'ui-grid-preview.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HHD grid preview</title><style>*{box-sizing:border-box}body{margin:0;background:#0e141d;font-family:"Segoe UI","Microsoft YaHei",sans-serif;color:#edf3fc}main{width:320px;margin:20px auto;background:#151e2b;border:1px solid #ffffff12;border-radius:18px;padding:16px 0 2px}header{padding:0 13px 14px;font-size:15px;font-weight:600}footer{text-align:center;font-size:10px;color:#718198;margin:16px}button{font:inherit;cursor:pointer}</style><main><header>Handheld Daemon</header>'+html(plugin.content.type())+'</main><style>'+fs.readFileSync(path.join(root,'tests/fixtures/steam-dialog-button.css'),'utf8')+'</style><footer>本地布局预览 · 非 Steam 实机截图</footer></html>');
console.log(path.join(out,'ui-grid-preview.html'));
