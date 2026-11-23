(function (D, R) {
  'use strict';
  const h = R.createElement;
  // Inherit Decky's active/inactive colors and stay crisp at sidebar size.
  const logo = () => h('svg',{viewBox:'0 0 24 24',width:'1em',height:'1em',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-label':'Handheld Daemon'},
    h('path',{d:'M7.5 5.5h9a4 4 0 0 1 3.9 3.1l1.5 7a2.5 2.5 0 0 1-4.1 2.4L15 15.5H9L6.2 18a2.5 2.5 0 0 1-4.1-2.4l1.5-7a4 4 0 0 1 3.9-3.1Z'}),
    h('path',{d:'M6.5 9v4M4.5 11h4M12.5 8l-2 4h3l-2 4'}),
    h('circle',{cx:17,cy:10,r:.8,fill:'currentColor',stroke:'none'}),
    h('circle',{cx:19,cy:12,r:.8,fill:'currentColor',stroke:'none'}));
  const button = (props,...children) => h(D.DialogButton,{...props,style:{width:"100%",minWidth:0,maxWidth:"100%",boxSizing:"border-box",whiteSpace:"normal",marginBottom:8}},...children);
  const maintenance = new Set(['hhd.settings.update_stable', 'hhd.settings.update_beta']);
  const controls = new Set(['bool', 'int', 'multiple', 'discrete', 'action', 'mode']);
  const get = (tree, path, fallback) => path.split('.').reduce((v, k) => v && v[k] !== undefined ? v[k] : undefined, tree) ?? fallback;
  function put(tree, path, value) {
    let n = tree; const p = path.split('.');
    for (let i = 0; i < p.length - 1; i++) n = n[p[i]] || (n[p[i]] = {});
    n[p[p.length - 1]] = value;
  }
  const copy = x => JSON.parse(JSON.stringify(x));
  const iconPaths={tdp:'M13 2 5 14h6l-1 8 9-13h-7l1-7Z',__compute:'M7 7h10v10H7z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',__fans:'M12 12c-7-1-8-7-4-9 4-2 6 3 4 9Zm0 0c4-6 10-4 10 0s-5 5-10 0Zm0 0c3 6-1 11-5 8s-2-7 5-8Z',rgb:'M12 3C7 3 3 7 3 12s4 9 9 9h1a2 2 0 0 0 1-4 2 2 0 0 1 1-4h3c5 0 3-10-6-10Z M7 10h.01M10 6h.01M15 6h.01M18 9h.01',__screen:'M3 4h18v13H3z M8 21h8m-4-4v4',__hud:'M3 3v18h18M6 15l4-5 4 3 6-8',shortcuts:'M8 12V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v5l-4 5h-5l-7-8a2 2 0 0 1 3-2l1 1Z',gamemode:'M12 2v9M6 5a9 9 0 1 0 12 0',__profiles:'M4 4h16v16H4z M8 4v6h8V4M8 20v-6h8v6',hhd:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',__diagnostics:'M3 12h4l3-8 4 16 3-8h4'};
  const moduleIcon=id=>h('svg',{viewBox:'0 0 24 24',width:20,height:20,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:iconPaths[id]||iconPaths.hhd}));
  // Scoped styles: Steam still owns control layout and gamepad focus behavior.
  const css = `
    .hhd-panel { --hhd-accent:#8bbcff; --hhd-muted:#94a3b8; min-width:0; max-width:100%; box-sizing:border-box; padding:2px 12px 16px; overflow-wrap:anywhere; color:#edf3fc; }
    .hhd-status { display:flex; align-items:center; gap:7px; min-height:20px; margin-bottom:12px; font-size:11px; color:var(--hhd-muted); line-height:1.5; }
    .hhd-status-dot { width:6px; height:6px; border-radius:50%; background:#74d9b0; flex-shrink:0; }
    .hhd-status[data-error=true] { color:#ffb2a9; }
    .hhd-status[data-error=true] .hhd-status-dot { background:#ffb2a9; }
    .hhd-summary { padding:16px; margin-bottom:18px; border:1px solid #91bfff25; border-radius:14px; background:linear-gradient(120deg,#28436455,#19283d70); }
    .hhd-summary-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .hhd-kicker { font-size:11px; color:#b4c4da; letter-spacing:.06em; }
    .hhd-mode { border:1px solid #91bfff25; border-radius:20px; padding:3px 8px; font-size:10px; color:#bad6ff; }
    .hhd-metrics { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-top:12px; }
    .hhd-metrics>div+div { border-left:1px solid #ffffff12; padding-left:16px; }
    .hhd-metric { font-size:30px; line-height:1.15; font-weight:650; font-variant-numeric:tabular-nums; letter-spacing:-.04em; }
    .hhd-metric small { font-size:12px; font-weight:500; color:#aabbd0; letter-spacing:0; margin-left:4px; }
    .hhd-note { font-size:10px; line-height:1.5; color:var(--hhd-muted); margin-top:5px; }
    .hhd-group { margin:0 0 16px; }
    .hhd-group-title { display:flex; align-items:center; justify-content:space-between; color:#a8b7cb; font-size:11px; font-weight:500; margin:0 1px 8px; letter-spacing:.06em; }
    .hhd-group-count { color:#65778e; font-size:10px; font-variant-numeric:tabular-nums; }
    .hhd-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    /* Steam's button.DialogButton.<native-class> has min-width:160px.
       Include the element and both local classes so its native rule cannot
       override the 134px grid track, even when Steam loads its CSS later. */
    .hhd-panel .hhd-grid button.hhd-module.DialogButton { display:flex; flex-direction:column; align-items:flex-start; justify-content:flex-start; gap:0; width:100%; min-width:0; max-width:100%; height:auto; min-height:100px; box-sizing:border-box; padding:12px; margin:0; border:1px solid #ffffff0c; border-radius:11px; background:#ffffff05 !important; box-shadow:none; color:#edf3fc !important; text-align:left; white-space:normal; font-family:inherit; }
    .hhd-module-icon { display:flex; align-items:center; justify-content:center; width:29px; height:29px; border-radius:8px; margin-bottom:9px; background:#89baff10; color:var(--hhd-accent); }
    .hhd-module-title { font-size:13px; font-weight:600; line-height:1.4; }
    .hhd-module-note { font-size:10px; color:var(--hhd-muted); line-height:1.5; margin-top:3px; }
    .hhd-panel .hhd-grid button.hhd-module.DialogButton:hover { background:#8bbcff0e !important; border-color:#8bbcff35; }
    .hhd-panel .hhd-grid button.hhd-module.DialogButton.gpfocus, .hhd-panel .hhd-grid button.hhd-module.DialogButton:focus-visible { outline:2px solid #9fc9ff !important; outline-offset:1px; background:#7aadf020 !important; color:#fff !important; }
    .hhd-panel .hhd-module.gpfocus .hhd-module-note { color:#c2d5ee; }
    .hhd-panel .hhd-grid button.hhd-module.DialogButton:last-child:nth-child(odd) { grid-column:1/-1; min-height:66px; display:grid; grid-template-columns:29px 1fr; column-gap:11px; align-items:center; }
    .hhd-grid .hhd-module:last-child:nth-child(odd) .hhd-module-icon { grid-row:1/3; margin:0; }
    .hhd-grid .hhd-module:last-child:nth-child(odd) .hhd-module-note { margin-top:1px; }
    .hhd-heading { font-size:20px; font-weight:650; margin:12px 0 4px; }
  `;
  function field(label, text, key) {
    return h(D.PanelSectionRow, {key}, h(D.Field, {label, description: text, children: null}));
  }
  function allLeaves(schema) {
    const out=[];
    function walk(n,p) {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'container') Object.entries(n.children || {}).forEach(([k,v]) => walk(v,p+'.'+k));
      else if (n.type === 'mode') {out.push({path:p+'.mode',type:'mode',node:n});Object.entries(n.modes || {}).forEach(([k,v]) => walk(v,p+'.'+k));}
      else if (n.type) out.push({path:p,type:n.type,node:n});
      else Object.entries(n).forEach(([k,v]) => walk(v,p?p+'.'+k:k));
    }
    walk(schema,''); return out;
  }
  return D.definePlugin(server => {
    const api = async (method,args={}) => {
      let timeout;
      const r = await Promise.race([
        server.callPluginMethod(method,args),
        new Promise((_,reject) => {timeout=setTimeout(() => reject(Error('插件连接超时，请点刷新重试')), 12000);})
      ]).finally(()=>clearTimeout(timeout));
      if (!r.success) throw Error(r.result || 'Decky 后端调用失败');
      if (!r.result || !r.result.ok) throw Error(r.result?.error || 'HHD 没有返回有效结果');
      return r.result;
    };
    // Keep lifecycle hooks outside Content: the QAM panel unmounts when closed.
    let colorDisposed=false,colorRestoreRunning=false,colorRestorePending=false;
    const colorHooks=[];
    async function restoreColor() {
      if(colorDisposed)return;
      colorRestorePending=true;
      if(colorRestoreRunning)return;
      colorRestoreRunning=true;
      try {
        // Merge synchronous event bursts without a debounce timer.
        await Promise.resolve();
        while(colorRestorePending&&!colorDisposed) {
          colorRestorePending=false;
          try {
            const result=await api('color_restore');
            if(result.error)console.warn('[HHD color]',result.error);
          } catch(e) {console.warn('[HHD color]',e.message);}
        }
      } finally {colorRestoreRunning=false;}
    }
    const steam=globalThis.SteamClient;
    for(const [owner,name] of [
      [steam?.UI,'RegisterForStartupFinished'],
      [steam?.UI,'RegisterForUIModeChanged'],
      [steam?.GameSessions,'RegisterForAppLifetimeNotifications'],
      [steam?.System,'RegisterForOnResumeFromSuspend']
    ]) {
      try {if(typeof owner?.[name]==='function')colorHooks.push(owner[name](()=>{void restoreColor();}));}
      catch(e) {console.warn('[HHD color] hook '+name,e.message);}
    }
    void restoreColor();
    const saved=globalThis.__hhdNativeState||(globalThis.__hhdNativeState={data:null,error:'',status:'正在连接 HHD…',category:'__home',advanced:false,busy:false,armed:'',profiles:[],profile:'',name:'My 15W'});
    if(typeof saved.name!=='string')saved.name='My 15W';
    if(saved.category==='controllers')saved.category='__home';
    const modules=[
      ['tdp','功耗与电池','TDP · 充电上限'],
      ['__compute','CPU / GPU','频率 · 加速 · 能效'],
      ['__fans','散热风扇','自动散热 · 风扇曲线'],
      ['rgb','灯光','颜色 · 亮度 · 灯效'],
      ['__screen','屏幕色彩','预设 · 饱和度 · 对比度'],
      ['__hud','性能监控','帧率 · 温度 · 占用'],
      ['shortcuts','手势与快捷键','上划键盘 · 触屏操作'],
      ['gamemode','系统操作','电源 · 触屏'],
      ['__profiles','配置管理','保存 · 读取 · 应用'],
      ['hhd','后台设置','功能开关 · 维护'],
      ['__diagnostics','诊断','连接状态 · 硬件读回']
    ];
    const groups=[
      ['性能与续航',['tdp','__compute','__fans']],
      ['画面与灯光',['__screen','__hud','rgb']],
      ['操作与管理',['shortcuts','gamemode','__profiles']],
      ['维护',['hhd','__diagnostics']]
    ];
    const listeners=new Set();
    const setData=v=>{if(saved.data===v)return;saved.data=v;listeners.forEach(fn=>fn());};
    const setError=v=>{if(saved.error===v)return;saved.error=v;listeners.forEach(fn=>fn());};
    const setStatus=v=>{if(saved.status===v)return;saved.status=v;listeners.forEach(fn=>fn());};
    const setCategory=v=>{saved.category=v;listeners.forEach(fn=>fn());};
    const setAdvanced=v=>{saved.advanced=v;listeners.forEach(fn=>fn());};
    const setBusy=v=>{saved.busy=v;listeners.forEach(fn=>fn());};
    const setArmed=v=>{saved.armed=v;listeners.forEach(fn=>fn());};
    const setProfiles=v=>{saved.profiles=v;listeners.forEach(fn=>fn());};
    const setProfile=v=>{saved.profile=v;listeners.forEach(fn=>fn());};
    const setName=v=>{saved.name=v;listeners.forEach(fn=>fn());};
    const current={current:saved.data},writing={current:false},queued={current:new Map()},timer={current:null},reading={current:false};
      const install = d => {current.current=d;if(true)setData(d);};
      async function refresh(manual=false) {
        if (writing.current || queued.current.size || reading.current) return;
        reading.current=true;
        try {
          const response=await api('snapshot',{known_version:current.current?.settings?current.current.state?.version:undefined});
          const previous=current.current,d={...previous,...response};
          if(!writing.current&&!queued.current.size){
            // Backend time advances on every read; only publish visible changes.
            const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
            if(!previous||!['state','hardware','settings','sections'].every(key=>equal(previous[key],d[key])))install(d);
            setError('');if(manual)setStatus('已重新读取后台和硬件');
          }
        }
        catch(e){if(true)setError(e.message);}
        finally {reading.current=false;}
      }
      async function flush() {
        if(writing.current || !queued.current.size)return;
        const changes=[...queued.current].map(([path,value])=>({path,value}));queued.current.clear();writing.current=true;
        if(true){setBusy(true);setStatus('正在写入…');setError('');}
        try {
          const d=await api('apply',{changes});
          // Do not overwrite a second slider change queued while the first request was in flight.
          queued.current.forEach((value,path)=>put(d.state,path,value));
          install(d);if(true)setStatus('设置已被后台接受；硬件状态见下方');
        } catch(e) {if(true){setError(e.message);setStatus('未确认成功，请刷新核对');}}
        finally {writing.current=false;if(true)setBusy(false);if(queued.current.size)timer.current=setTimeout(flush,100);}
      }
      function change(path,value) {
        if(path==='tdp.asus.tdp_v2.custom.tdp') {
          queued.current.set('tdp.asus.tdp_v2.mode','custom');
          if(current.current)put(current.current.state,'tdp.asus.tdp_v2.mode','custom');
        }
        queued.current.set(path,value);
        if(current.current){const d={...current.current,state:copy(current.current.state)};put(d.state,path,value);install(d);}
        clearTimeout(timer.current);timer.current=setTimeout(flush,300);
      }
    function ColorPanel({advanced=false}={}) {
      const [color,setColor]=R.useState(null),[message,setMessage]=R.useState('正在读取屏幕调色…');
      const pending=R.useRef({}),timer=R.useRef(null),running=R.useRef(false),alive=R.useRef(true);
      const load=async()=>{try{const d=await api('color');if(alive.current){setColor(d);setMessage(d.error||'');}}catch(e){if(alive.current)setMessage(e.message);}};
      async function flush() {
        if(running.current||!Object.keys(pending.current).length)return;
        const args=pending.current;pending.current={};running.current=true;
        try{const d=await api('color',args);if(alive.current){setColor({...d,color:{...d.color,...pending.current.changes}});setMessage('调色已应用并保存');}}
        catch(e){if(alive.current){setMessage(e.message);await load();}}
        finally{running.current=false;if(Object.keys(pending.current).length)flush();}
      }
      function send(args) {
        pending.current={...pending.current,...args, ...(args.changes?{changes:{...pending.current.changes,...args.changes}}:{})};
        if(args.preset)delete pending.current.changes;
        clearTimeout(timer.current);timer.current=setTimeout(flush,args.changes?300:0);
        if(args.changes)setColor(c=>({...c,color:{...c.color,...args.changes}}));
      }
      R.useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;clearTimeout(timer.current);flush();};},[]);
      if(!color)return field('屏幕色彩',message,'color-loading');
      const names={native:'原生 / 关闭',natural:'自然增强',vivid:'鲜艳（120 / 10）',soft:'柔和鲜艳'};
      const labels={saturation:'饱和度',contrast:'对比度',vibrance:'自然饱和度',temperature:'色温（正值偏暖）',gamma:'暗部亮度',black:'黑位',gain_r:'红色增益',gain_g:'绿色增益',gain_b:'蓝色增益'};
      const neutral={saturation:100,contrast:0,vibrance:0,temperature:0,gamma:0,black:0,gain_r:100,gain_g:100,gain_b:100};
      const selected=Object.keys(names).find(k=>k==='native'?!color.enabled:color.enabled&&Object.entries({...neutral,...{natural:{saturation:110,contrast:5},vivid:{saturation:120,contrast:10},soft:{saturation:110,contrast:5,vibrance:15}}[k]}).every(([f,v])=>color.color[f]===v))||'custom';
      return h(D.PanelSection,{title:'屏幕色彩'},
        field('状态',message||color.error||(color.applied?'已应用':'等待应用'),'color-status'),
        h(D.ToggleField,{label:'启用屏幕调色',checked:color.enabled,disabled:!color.supported,onChange:v=>send({enabled:!!v})}),
        h(D.DropdownItem,{label:'预设',rgOptions:[...Object.entries(names).map(([data,label])=>({data,label})),{data:'custom',label:'自定义'}],selectedOption:selected,disabled:!color.supported,onChange:o=>{if(o.data!=='custom')send({preset:o.data});}}),
        ...Object.entries(labels).filter(([key])=>advanced||['saturation','contrast','vibrance'].includes(key)).map(([key,label])=>h(D.PanelSectionRow,{key:'color-'+key},h(D.SliderField,{label,value:color.color[key],min:color.ranges[key][0],max:color.ranges[key][1],step:1,showValue:true,disabled:!color.supported||!color.enabled,onChange:v=>send({changes:{[key]:Math.round(v)}})}))),
        button({onClick:load},'重新读取调色状态'),
        field('说明','适用于 SDR 游戏；调色不会让 LCD 获得 OLED 的纯黑。原生预设可随时恢复。','color-help'));
    }
    function HudPanel() {
      const [hud,setHud]=R.useState(null),[error,setHudError]=R.useState(''),[pending,setPending]=R.useState(false);
      const chain=R.useRef(Promise.resolve()),alive=R.useRef(true);
      const load=()=>{setHudError('');api('hud').then(d=>{if(alive.current)setHud(d);}).catch(e=>{if(alive.current)setHudError(e.message);});};
      R.useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;};},[]);
      const send=args=>{
        setPending(true);setHudError('');
        chain.current=chain.current.catch(()=>{}).then(()=>api('hud',args)).then(d=>{if(alive.current)setHud(d);}).catch(e=>{if(alive.current)setHudError(e.message);}).finally(()=>{if(alive.current)setPending(false);});
      };
      if(!hud)return h('div',null,field('性能监控',error||'正在读取 MangoHud…','hud-loading'),error?button({onClick:load},'重试读取监控'):null);
      return h('div',{'data-hhd-hud':true},
        error?h('div',{role:'alert',style:{color:'#ffb2a9',overflowWrap:'anywhere'}},error):null,
        h(D.PanelSection,{title:'显示设置'},h(D.PanelSectionRow,null,h(D.ToggleField,{label:'显示性能监控',checked:hud.enabled,disabled:pending,onChange:v=>send({enabled:!!v})})),field('即时更新',hud.notice,'hud-help')),
        ...hud.groups.map(group=>h(D.PanelSection,{key:group.title,title:group.title},...group.items.map(item=>h(D.PanelSectionRow,{key:item.key},h(D.ToggleField,{label:item.label,checked:!!hud.selected[item.key],disabled:pending,onChange:v=>send({changes:{[item.key]:!!v}})}))))));
    }
    function Content() {
      const [data,localData]=R.useState(saved.data);
      const [error,localError]=R.useState(saved.error);
      const [status,localStatus]=R.useState(saved.status);
      const [category,localCategory]=R.useState(saved.category);
      const [advanced,localAdvanced]=R.useState(saved.advanced);
      const [busy,localBusy]=R.useState(saved.busy);
      const [armed,localArmed]=R.useState(saved.armed);
      const [profiles,localProfiles]=R.useState(saved.profiles);
      const [profile,localProfile]=R.useState(saved.profile);
      const [name,localName]=R.useState(saved.name);
      const pageRoot=R.useRef(null);
      // Only move focus on page entry. Polling and dropdown dismissal must not
      // steal focus from the control the user is adjusting.
      R.useEffect(()=>{
        const selector=category==='__home'?'[data-hhd-module="'+(saved.lastModule||'tdp')+'"]':'[data-hhd-back]';
        pageRoot.current?.querySelector(selector)?.focus();
      },[category,!!data]);
      R.useEffect(()=>{const sync=()=>{localData(saved.data);localError(saved.error);localStatus(saved.status);localCategory(saved.category);localAdvanced(saved.advanced);localBusy(saved.busy);localArmed(saved.armed);localProfiles(saved.profiles);localProfile(saved.profile);localName(saved.name);};listeners.add(sync);sync();refresh(true);const interval=setInterval(()=>{if(!['__screen','__hud','__profiles'].includes(saved.category))refresh();},4000);return()=>{listeners.delete(sync);clearInterval(interval);};},[]);
      async function loadProfiles() {
        try {const d=await api('profiles');setProfiles(d.result || []);}catch(e){setError(e.message);}
      }
      R.useEffect(()=>{if(category==='__profiles')loadProfiles();},[category]);
      async function profileAction(operation) {
        const chosen=operation==='set'?name:profile;
        const action='profile:'+operation;
        if(['apply','del'].includes(operation) && armed!==action){setArmed(action);return;}
        setArmed('');setBusy(true);
        try {
          clearTimeout(timer.current);
          await flush();
          while(writing.current||queued.current.size)await new Promise(r=>setTimeout(r,50));
          if(saved.error)throw Error('设置尚未确认成功，请刷新后再操作配置');
          await api('profiles',{operation,name:chosen,state:operation==='set'?current.current.state:null,confirmed:true});
          setStatus(operation==='set'?'配置已保存：'+chosen:'配置操作完成');setError('');
          await loadProfiles();if(operation==='set')setProfile(chosen);if(operation==='del')setProfile('');
          if(operation==='apply')await refresh(true);
        }
        catch(e){setError(e.message);}finally{setBusy(false);}
      }
      function renderNode(n,path,depth=0) {
        if(!n || typeof n!=='object')return null;
        const tags=n.tags||[];
        if(tags.includes('hidden')||tags.includes('hide'))return null;
        if(!advanced&&(tags.includes('advanced')||tags.includes('expert')))return null;
        const value=get(data.state,path,n.default),label=n.title||path.split('.').pop();
        const help=[n.hint,advanced&&tags.includes('expert')?'高级选项':null].filter(Boolean).join(' ');
        if(n.type==='container') {
          const children=Object.entries(n.children||{}).map(([k,v])=>renderNode(v,path+'.'+k,depth+1)).filter(Boolean);
          if(!children.length)return n.hint?field(label,n.hint,path):null;
          return h('div',{key:path,style:{marginBottom:12}},!tags.includes('hide-title')?h('div',{style:{fontSize:14,fontWeight:600,margin:'12px 0 8px',opacity:.85}},label):null,children);
        }
        if(n.type==='mode') {
          const selected=get(data.state,path+'.mode',n.default);
          const options=Object.entries(n.modes||{}).map(([k,v])=>({data:k,label:v.title||k}));
          return h('div',{key:path},h(D.PanelSectionRow,null,h(D.DropdownItem,{label,description:help,rgOptions:options,selectedOption:selected,onChange:o=>change(path+'.mode',o.data),disabled:busy})),renderNode(n.modes?.[selected]?{...n.modes[selected],tags:[...(n.modes[selected].tags||[]),'hide-title']}:null,path+'.'+selected,depth+1));
        }
        if(n.type==='bool')return h(D.PanelSectionRow,{key:path},h(D.ToggleField,{label,description:help,checked:!!value,disabled:busy,onChange:v=>change(path,!!v)}));
        if(n.type==='int')return h(D.PanelSectionRow,{key:path},h(D.SliderField,{label,description:help,value:Number(value??n.min),min:n.min,max:n.max,step:n.step||1,showValue:true,valueSuffix:n.unit||'',disabled:busy,onChange:v=>change(path,Math.round(v))}));
        if(n.type==='multiple'||n.type==='discrete') {
          const options=n.type==='discrete'?(n.options||[]).map(v=>({data:v,label:String(v)+(n.unit||'')})):Object.entries(n.options||{}).map(([k,v])=>({data:k,label:typeof v==='string'?v:(v.title||k)}));
          return h(D.PanelSectionRow,{key:path},h(D.DropdownItem,{label,description:help,rgOptions:options,selectedOption:value,disabled:busy,onChange:o=>change(path,o.data)}));
        }
        if(n.type==='action') {
          if(maintenance.has(path))return field(label,'本机采用维护更新；已阻止会卸载功耗依赖并卡住后台的内置更新。',path);
          return h(D.PanelSectionRow,{key:path},button({description:help,layout:'below',disabled:busy,onClick:()=>{if(armed===path){setArmed('');change(path,true);}else setArmed(path);}},armed===path?'确认执行：'+label:label));
        }
        if(n.type==='display')return value===undefined||value===null||value===''?null:field(label,String(value),path);
        if(n.type==='version')return null;
        return field(label,'此项为后台内部数据，请在诊断页查看。',path);
      }
      const top=[h('style',{key:'styles'},css),h('div',{key:'status',role:error?'alert':'status',className:'hhd-status','data-error':!!error,title:error||status},h('span',{className:'hhd-status-dot'}),error||(!data?status:busy?'正在应用设置…':category==='__home'?'HHD 已连接':status)),error?button({key:'retry',onClick:()=>refresh(true)},'重新连接 / 刷新'):null];
      if(!data)return h('div',null,top);
      const navigate=page=>{if(page!=='__home')saved.lastModule=page;setCategory(page);setArmed('');};
      const hw=data.hardware||{};
      const activeModule=modules.find(([id])=>id===category);
      if(!activeModule) {
        top.push(h('div',{key:'summary',className:'hhd-summary'},
          h('div',{className:'hhd-summary-top'},h('div',{className:'hhd-kicker'},'设备概览'),h('span',{className:'hhd-mode'},get(data.state,'tdp.asus.tdp_v2.mode')==='custom'?'自定义':'预设模式')),
          h('div',{className:'hhd-metrics'},
            h('div',null,h('div',{className:'hhd-metric'},hw.ppt_pl1_spl??'—',h('small',null,'W')),h('div',{className:'hhd-note'},'持续功耗上限')),
            h('div',null,h('div',{className:'hhd-metric','data-hhd-temperature':true},hw.gpu_temp!=null&&Number.isFinite(Number(hw.gpu_temp))?(Number(hw.gpu_temp)/1000).toFixed(0):'—',h('small',null,'°C')),h('div',{className:'hhd-note'},'GPU 温度')))));
        for(const [title,ids] of groups) {
          const items=modules.filter(([id])=>ids.includes(id)&&(id.startsWith('__')||data.settings[id]));
          if(!items.length)continue;
          top.push(h('section',{key:title,className:'hhd-group','aria-label':title},
            h('h2',{className:'hhd-group-title'},title,h('span',{className:'hhd-group-count'},String(items.length).padStart(2,'0'))),
            h(D.Focusable,{className:'hhd-grid','data-hhd-grid':title},...items.map(([id,label,description])=>
              h(D.DialogButton,{key:id,'data-hhd-module':id,className:'hhd-module',onClick:()=>navigate(id)},
                h('span',{className:'hhd-module-icon'},moduleIcon(id)),h('div',{className:'hhd-module-title'},label),h('div',{className:'hhd-module-note'},description))))));
        }
        return h('div',{ref:pageRoot,'data-hhd-page':'home',className:'hhd-panel'},top);
      }
      top.push(h(D.PanelSection,{key:'nav'},h(D.PanelSectionRow,null,button({'data-hhd-back':true,onClick:()=>navigate('__home')},'‹ 返回模块')),
        h('div',{className:'hhd-heading'},activeModule[1]),
        h('div',{style:{fontSize:12,opacity:.65,marginBottom:12}},activeModule[2]),
        !['__profiles','__diagnostics','__hud'].includes(category)?h(D.PanelSectionRow,null,h(D.ToggleField,{label:'高级选项',checked:advanced,onChange:setAdvanced})):null));
      if(category==='__hud') {
        top.push(h(HudPanel,{key:'performance-hud'}));
      } else if(category==='__screen') {
        top.push(h(ColorPanel,{key:'screen-color',advanced}));
      } else if(category==='__profiles') {
        top.push(h(D.PanelSection,{key:'profiles',title:'配置'},h(D.DropdownItem,{label:'已有配置',rgOptions:profiles.map(p=>({data:p,label:p})),selectedOption:profile,onChange:o=>setProfile(o.data)}),button({disabled:busy||!profile,onClick:()=>profileAction('apply')},armed==='profile:apply'?'确认应用配置':'应用配置'),button({disabled:busy||!profile,onClick:()=>profileAction('del')},armed==='profile:del'?'确认删除配置':'删除配置'),h(D.TextField,{label:'名称（英文 / 数字 / 空格）',value:name,onChange:e=>setName(typeof e==='string'?e:e.currentTarget?.value??e.target?.value??'')}),button({disabled:busy||!name.trim(),onClick:()=>profileAction('set')},'保存当前设置')));
      } else if(category==='__diagnostics') {
        const leaves=allLeaves(data.settings),visible=leaves.filter(x=>!['hidden','hide'].some(t=>(x.node.tags||[]).includes(t)));
        top.push(h(D.PanelSection,{title:'接口覆盖',key:'coverage'},field('当前设置定义',leaves.length+' 项；'+visible.filter(x=>controls.has(x.type)).length+' 个可见控制项（含不同模式分支）','count'),field('版本',String(data.state.version),'version'),field('维护说明','内置自更新已替换为维护说明；启动、充电灯效等高级项已保留。','maintenance')));
        Object.entries(data.hardware||{}).forEach(([k,v])=>top.push(field(k,Array.isArray(v)?v.join(' / '):String(v??'不可读'),k)));
        leaves.filter(x=>['hidden','hide'].some(t=>(x.node.tags||[]).includes(t))).forEach(x=>top.push(field(x.path,String(get(data.state,x.path,'暂无读数')),x.path)));
        top.push(h(D.PanelSection,{key:'refresh'},button({onClick:()=>refresh(true)},'重新读取硬件')));
      } else if(category==='tdp') {
        const asus=data.settings.tdp?.asus?.children||{};
        const tdp=asus.tdp_v2;
        if(tdp) {
          top.push(h(D.PanelSection,{key:'power',title:'功耗上限'},
            field('实际硬件上限',[hw.ppt_pl1_spl,hw.ppt_pl2_sppt,hw.ppt_fppt].map(x=>x??'?').join(' / ')+' W（持续 / 慢速 / 快速）','power-readback'),
            h(D.PanelSectionRow,{key:'tdp.asus.tdp_v2.custom.tdp'},h(D.SliderField,{label:'目标功耗',value:get(data.state,'tdp.asus.tdp_v2.custom.tdp',15),min:tdp.modes.custom.children.tdp.min,max:tdp.modes.custom.children.tdp.max,step:1,showValue:true,valueSuffix:' W',description:'调整即启用自定义功耗；上限不等于整机实时耗电。',onChange:v=>change('tdp.asus.tdp_v2.custom.tdp',Math.round(v))})),
            h(D.PanelSectionRow,null,button({disabled:busy,onClick:()=>{change('tdp.asus.tdp_v2.custom.boost',false);change('tdp.asus.tdp_v2.custom.tdp',15);}},'一键固定 15W')),
            renderNode(tdp.modes.custom.children.boost,'tdp.asus.tdp_v2.custom.boost'),
            advanced?renderNode({...tdp,modes:Object.fromEntries(Object.entries(tdp.modes).map(([k,v])=>[k,{...v,children:{}}]))},'tdp.asus.tdp_v2'):null));
        }
        if(data.settings.tdp?.battery)top.push(h(D.PanelSection,{key:'battery',title:'电池与充电'},renderNode(data.settings.tdp.battery,'tdp.battery')));
        if(advanced)Object.entries(asus).filter(([k])=>!['tdp_v2','fan'].includes(k)).forEach(([k,n])=>top.push(renderNode(n,'tdp.asus.'+k)));
        if(advanced)Object.entries(data.settings.tdp||{}).filter(([k])=>!['asus','battery','amd_energy'].includes(k)).forEach(([k,n])=>top.push(renderNode(n,'tdp.'+k)));
      } else if(category==='__fans') {
        const n=data.settings.tdp?.asus?.children?.fan;
        top.push(h(D.PanelSection,{key:'fan',title:'风扇控制'},field('实时转速',(hw.fan_rpm||[]).join(' / ')+' RPM','fans'),n?renderNode(n,'tdp.asus.fan'):field('状态','当前设备没有提供风扇控制','fan-unavailable')));
      } else if(category==='__compute') {
        if(data.settings.tdp?.amd_energy)top.push(h(D.PanelSection,{key:'compute'},renderNode(data.settings.tdp.amd_energy,'tdp.amd_energy')));
      } else if(category==='shortcuts') {
        const touch=data.settings.shortcuts?.touchscreen;
        if(touch)top.push(h(D.PanelSection,{key:'touchscreen',title:'触屏手势'},
          field('上划弹出键盘','从屏幕底部上划可调用 Steam 键盘；下方可修改动作。需保持系统操作中的触屏和手势可用。','swipe-help'),
          renderNode({...touch,title:'手势设置',children:{...touch.children,...(touch.children?.bottom?{bottom:{...touch.children.bottom,title:'从屏幕底部上划'}}:{})}},'shortcuts.touchscreen')));
        Object.entries(data.settings.shortcuts||{}).filter(([key])=>key!=='touchscreen'&&(key==='keyboard'||advanced)).forEach(([key,n])=>
          top.push(h(D.PanelSection,{key},renderNode(n,'shortcuts.'+key))));
      } else {
        Object.entries(data.settings[category]||{}).forEach(([k,n])=>top.push(h(D.PanelSection,{key:k},renderNode(n,category+'.'+k))));
        if(category==='rgb') {
          const lighting=[];
          Object.entries(data.settings.controllers||{}).forEach(([device,n])=>{
            for(const key of ['rgb_boot','rgb_charging'])if(n.children?.[key])lighting.push(renderNode({...n.children[key],tags:(n.children[key].tags||[]).filter(t=>t!=='advanced')},'controllers.'+device+'.'+key));
          });
          if(lighting.length)top.push(h(D.PanelSection,{key:'device-lighting',title:'启动与充电灯效'},lighting));
        }
      }
      if(!['__profiles','__diagnostics'].includes(category))top.push(h(D.PanelSection,{key:'refresh'},h(D.PanelSectionRow,null,button({disabled:busy,onClick:()=>refresh(true)},'刷新当前状态'))));
      return h('div',{ref:pageRoot,'data-hhd-page':category,className:'hhd-panel'},
        h(D.Focusable,{onCancelActionDescription:'返回模块',onCancelButton:event=>{
          event.preventDefault();event.stopPropagation();navigate('__home');
        }},top));
    }
    return {title:h('div',{className:D.staticClasses.Title},'Handheld Daemon'),content:h(Content),icon:logo(),onDismount(){colorDisposed=true;colorRestorePending=false;for(const hook of colorHooks){try{hook?.unregister();}catch(e){console.warn('[HHD color] unregister',e.message);}}}};
  });
})(DFL, SP_REACT);
