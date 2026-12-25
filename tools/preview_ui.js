// Static, offline layout preview of the real plugin. Native Steam control
// styles are loaded last so the fixture can reproduce the sidebar width bug.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('index.js');
const settings = JSON.parse(read('tests/fixtures/schema.json'));
const nativeStyle = read('tests/fixtures/steam-dialog-button.css');
const sensors = {
  ppt_pl1_spl:'15', ppt_pl2_sppt:'19', ppt_fppt:'24', cpu_temp:'58300', gpu_temp:'65000',
  fan_rpm:['2380','2450'], battery_capacity:'74', battery_status:'Discharging', charge_limit:'80',
  battery_power_mw:13560, battery_minutes:245
};
const React = {
  createElement:(type, props, ...children)=>({type,props:props||{},children}),
  useState:value=>[value,()=>{}], useEffect:()=>{}, useRef:value=>({current:value})
};
const Decky = new Proxy({definePlugin:fn=>fn,staticClasses:{}},{get:(obj,key)=>obj[key]||key});
const escape = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const attributes = {className:'class',strokeWidth:'stroke-width',strokeLinecap:'stroke-linecap',strokeLinejoin:'stroke-linejoin'};
function html(node) {
  if(node==null||node===false)return '';
  if(Array.isArray(node))return node.map(html).join('');
  if(typeof node!=='object')return escape(node);
  if(typeof node.type==='function')return html(node.type(node.props));
  const tag={Focusable:'div',DialogButton:'button'}[node.type]||node.type;
  const props={...node.props};
  if(node.type==='DialogButton')props.className=(props.className||'')+' DialogButton cXzBZxhPBl7fZs9LODEnc';
  const attrs=Object.entries(props)
    .filter(([key,value])=>!['key','ref','children','style'].includes(key)&&!key.startsWith('on')&&value!=null)
    .map(([key,value])=>' '+(attributes[key]||key)+'="'+escape(value)+'"').join('');
  return '<'+tag+attrs+'>'+html(node.children)+'</'+tag+'>';
}

function panel({locale='zh_CN', mode='custom', metrics, hardware=sensors}={}) {
  const state=JSON.parse(read('tests/fixtures/state.json'));
  state.tdp.asus.tdp_v2.mode=mode;
  const saved={data:{ok:true,settings,state,hardware},category:'__home',uiLanguage:locale,metrics,profiles:[],name:'Test'};
  const plugin=vm.runInNewContext(source,{DFL:Decky,SP_REACT:React,console,setTimeout,clearTimeout,__hhdNativeState:saved})(
    {callPluginMethod:async()=>({success:true,result:{ok:true}})});
  try {
    return '<main lang="'+escape(locale.replace('_','-'))+'"><header>Handheld Daemon</header>'+html(plugin.content.type())+'</main>';
  } finally {plugin.onDismount();}
}

function preview(panels) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>HHD · 设备概览预览</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#0e141d;font-family:"Segoe UI","Microsoft YaHei",sans-serif;color:#edf3fc}
article{display:flex;gap:20px;flex-wrap:wrap;justify-content:center;align-items:flex-start;margin:20px auto}
main{width:302px;max-width:100%;background:#151e2b;border:1px solid #ffffff12;border-radius:18px;padding:16px 0 2px}
header{padding:0 13px 14px;font-size:15px;font-weight:600}
aside{text-align:center;font-size:12px;color:#9cabbf;margin:18px 0}
button{font:inherit}
</style><aside>本地布局预览 · 模拟读数 · 非 Steam 实机截图</aside>
<article>${panels.map(panel).join('')}</article><style>${nativeStyle}</style></html>`;
}

if(require.main===module) {
  const compare=process.argv.includes('--compare');
  const content=preview(compare?[
    {locale:'zh_CN'},
    {locale:'zh_TW',mode:'balanced',metrics:['battery_capacity','battery_status','battery_power_mw','battery_minutes']},
    {locale:'en',mode:'performance',metrics:['ppt_pl1_spl','ppt_pl2_sppt','fan_rpm','charge_limit']}
  ]:[{}]);
  const out=path.join(root,'artifacts',compare?'ui-overview-preview.html':'ui-grid-preview.html');
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,content);
  console.log(out);
}
module.exports={preview,sensors};
