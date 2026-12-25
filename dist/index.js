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
  // Mirrors main.py MAINTENANCE_TEXT. HHD uses 'C' for English.
  const maintenanceNote = locale => {
    const l=String(locale||'');
    return l.startsWith('zh_TW')?'本機採用維護更新；已阻擋會移除功耗依賴並卡住後台的內建更新。'
      :l.startsWith('zh')?'本机采用维护更新；已阻止会卸载功耗依赖并卡住后台的内置更新。'
      :'This deck uses the maintenance updater; the built-in self-update (which removes power dependencies and stalls the daemon) is blocked.';
  };
  // Plugin-authored UI strings. Schema titles/hints come from HHD already localized;
  // the plugin can independently follow HHD or the user's local preference.
  const STR = {
    zh_CN: {
      uiLanguage:'插件界面语言', uiAuto:'自动', uiHelp:'只影响插件文字和性能监控。设备设置的名称与说明仍由 HHD 提供。',
      connecting:'正在连接 HHD…', connected:'HHD 已连接', applying:'正在应用设置…', reread:'已重新读取后台和硬件',
      writing:'正在写入…', accepted:'设置已被后台接受；硬件状态见下方', unconfirmed:'未确认成功，请刷新核对',
      apiTimeout:'插件连接超时，请点刷新重试', apiFailed:'Decky 后端调用失败', apiInvalid:'HHD 没有返回有效结果',
      reconnect:'重新连接 / 刷新', refresh:'刷新当前状态', back:'返回模块', backToModules:'‹ 返回模块', advanced:'高级选项',
      homeKicker:'设备概览', homeCustom:'自定义', editOverview:'编辑概览', metricsTitle:'概览指标',
      metricsHelp:'选择 2 至 4 项，按选中顺序显示。选满时先关闭一项。', metricsReset:'恢复默认指标',
      'metric.gpu_temp':'GPU 温度', 'metric.cpu_temp':'CPU 温度', 'metric.ppt_pl1_spl':'PL1 持续上限',
      'metric.ppt_pl2_sppt':'PL2 短时上限', 'metric.ppt_fppt':'FPPT 峰值上限', 'metric.fan_rpm':'风扇转速 · RPM',
      'metric.battery_capacity':'电池电量', 'metric.battery_status':'充电状态', 'metric.charge_limit':'充电上限',
      'metric.battery_power_mw':'整机放电功率', 'metric.battery_minutes':'预计续航', dischargeOnly:'放电时显示', minuteUnit:'分钟',
      'metric.tdp':'自定义目标', 'metric.savedTdp':'上次自定义目标', noChargeLimit:'未限制',
      'battery.Charging':'充电中', 'battery.Discharging':'放电中', 'battery.Not charging':'未充电', 'battery.Full':'已充满',
      'preset.quiet':'静音', 'preset.balanced':'平衡', 'preset.performance':'性能', 'preset.unknown':'预设模式',
      homePresetNote:'预设模式下，功耗上限读数可能保留上次自定义值。',
      homePillAria:'当前功耗模式：{mode}，点击进入功耗设置',
      'mod.tdp':['功耗与电池','TDP · 充电上限'],
      'mod.__compute':['CPU / GPU','频率 · 加速 · 能效'],
      'mod.__fans':['散热风扇','自动散热 · 风扇曲线'],
      'mod.rgb':['灯光','颜色 · 亮度 · 灯效'],
      'mod.__screen':['屏幕色彩','预设 · 饱和度 · 对比度'],
      'mod.__hud':['性能监控','帧率 · 温度 · 占用'],
      'mod.shortcuts':['手势与快捷键','上划键盘 · 触屏操作'],
      'mod.gamemode':['系统操作','电源 · 触屏'],
      'mod.hhd':['后台设置','功能开关 · 维护'],
      'mod.__profiles':['配置管理','保存 · 读取 · 应用'],
      'mod.__diagnostics':['诊断','连接状态 · 硬件读回'],
      'group.power':['性能与续航',['tdp','__compute','__fans']], 'group.display':['画面与灯光',['__screen','__hud','rgb']],
      'group.input':['操作与管理',['shortcuts','gamemode','__profiles']], 'group.system':['维护',['hhd','__diagnostics']],
      colorReading:'正在读取屏幕调色…', colorApplied:"调色已应用并保存", colorTitle:'屏幕色彩', colorStatus:'状态', colorAppliedShort:'已应用', colorPending:'等待应用',
      colorEnable:"启用屏幕调色", colorPreset:'预设', colorCustom:'自定义', colorCustomMsg:"已切换为自定义：所有滑块均可调整", colorReload:"重新读取调色状态", colorHelpLabel:'说明',
      colorHelp:'适用于 SDR 游戏；调色不会让 LCD 获得 OLED 的纯黑。原生预设可随时恢复。',
      'color.native':'原生 / 关闭', 'color.natural':'自然增强', 'color.vivid':'鲜艳（120 / 10）', 'color.soft':'柔和鲜艳',
      'color.saturation':'饱和度', 'color.contrast':'对比度', 'color.vibrance':'自然饱和度', 'color.temperature':'色温（正值偏暖）', 'color.gamma':'暗部亮度', 'color.black':'黑位', 'color.gain_r':'红色增益', 'color.gain_g':'绿色增益', 'color.gain_b':'蓝色增益',
      hudTitle:'性能监控', hudReading:'正在读取 MangoHud…', hudRetry:'重试读取监控', hudShow:'显示性能监控', hudLive:'即时更新',
      hudAll:'显示全部 {count} 项', hudCommon:'常用和已启用的指标', hudHelp:'指标说明', hudHideHelp:'收起说明', hudReload:'重新读取监控配置', colorOff:'已关闭',
      profileUnconfirmed:'设置尚未确认成功，请刷新后再操作配置', profileSaved:'配置已保存：', profileDone:'配置操作完成',
      profilesExisting:'已有配置', profilesApplyConfirm:"确认应用配置", profilesApply:"应用配置", profilesDeleteConfirm:"确认删除配置", profilesDelete:"删除配置",
      profilesName:"名称（英文 / 数字 / 空格）", profilesSave:"保存当前设置", profilesReplace:'确认覆盖「{name}」',
      confirmAction:'确认执行：', internalHint:"此项为后台内部数据，请在诊断页查看。",
      diagTitle:'接口覆盖', diagSchema:'当前设置定义', diagSections:' 项；', diagLeaves:' 个可见控制项（含不同模式分支）', diagVersion:'版本', diagMaintenance:'维护说明',
      diagMaintenanceNote:'内置自更新已替换为维护说明；启动、充电灯效等高级项已保留。', unreadable:'不可读', noReading:'暂无读数', rereadHw:'重新读取硬件',
      tdpReadback:'实际硬件上限', tdpReadbackSuffix:' W（持续 / 慢速 / 快速）', tdpTarget:'目标功耗',
      tdpTargetDesc:"调整即启用自定义功耗；上限不等于整机实时耗电。", tdpPin15:"一键固定 15W", tdpBattery:'电池与充电',
      fansTitle:'风扇控制', fansRpm:'实时转速', fansRpmUnit:' RPM', fansState:'状态', fansUnavailable:'当前设备没有提供风扇控制',
      scGestures:'触屏手势', scDisabled:'请先在系统操作中启用触屏和手势。', scSwipeUp:'从屏幕底部上划',
      rgbTitle:'启动与充电灯效',
    },
    zh_TW: {
      uiLanguage:'外掛介面語言', uiAuto:'自動', uiHelp:'只影響外掛文字與效能監控。裝置設定的名稱和說明仍由 HHD 提供。',
      connecting:'正在連線 HHD…', connected:'HHD 已連線', applying:'正在套用設定…', reread:'已重新讀取後台與硬體',
      writing:'正在寫入…', accepted:'設定已被後台接受；硬體狀態見下方', unconfirmed:'未確認成功，請重新整理核對',
      apiTimeout:'外掛連線逾時，請點重新整理重試', apiFailed:'Decky 後端呼叫失敗', apiInvalid:'HHD 沒有回傳有效結果',
      reconnect:'重新連線 / 重新整理', refresh:'重新整理目前狀態', back:'返回模組', backToModules:'‹ 返回模組', advanced:'進階選項',
      homeKicker:'裝置概覽', homeCustom:'自訂', editOverview:'編輯概覽', metricsTitle:'概覽指標',
      metricsHelp:'選擇 2 至 4 項，依選取順序顯示。選滿時請先關閉一項。', metricsReset:'還原預設指標',
      'metric.gpu_temp':'GPU 溫度', 'metric.cpu_temp':'CPU 溫度', 'metric.ppt_pl1_spl':'PL1 持續上限',
      'metric.ppt_pl2_sppt':'PL2 短時上限', 'metric.ppt_fppt':'FPPT 峰值上限', 'metric.fan_rpm':'風扇轉速 · RPM',
      'metric.battery_capacity':'電池電量', 'metric.battery_status':'充電狀態', 'metric.charge_limit':'充電上限',
      'metric.battery_power_mw':'整機放電功率', 'metric.battery_minutes':'預計續航', dischargeOnly:'放電時顯示', minuteUnit:'分鐘',
      'metric.tdp':'自訂目標', 'metric.savedTdp':'上次自訂目標', noChargeLimit:'未限制',
      'battery.Charging':'充電中', 'battery.Discharging':'放電中', 'battery.Not charging':'未充電', 'battery.Full':'已充滿',
      'preset.quiet':'寧靜', 'preset.balanced':'平衡', 'preset.performance':'效能', 'preset.unknown':'預設模式',
      homePresetNote:'預設模式下，功耗上限讀數可能保留上次自訂值。',
      homePillAria:'目前功耗模式：{mode}，點擊進入功耗設定',
      'mod.tdp':['功耗與電池','TDP · 充電上限'],
      'mod.__compute':['CPU / GPU','頻率 · 加速 · 能效'],
      'mod.__fans':['散熱風扇','自動散熱 · 風扇曲線'],
      'mod.rgb':['燈光','顏色 · 亮度 · 燈效'],
      'mod.__screen':['螢幕色彩','預設 · 飽和度 · 對比'],
      'mod.__hud':['效能監控','幀率 · 溫度 · 佔用'],
      'mod.shortcuts':['手勢與快捷鍵','上劃鍵盤 · 觸控操作'],
      'mod.gamemode':['系統操作','電源 · 觸控'],
      'mod.hhd':['後台設定','功能開關 · 維護'],
      'mod.__profiles':['設定檔管理','儲存 · 讀取 · 套用'],
      'mod.__diagnostics':['診斷','連線狀態 · 硬體讀回'],
      'group.power':['效能與續航',['tdp','__compute','__fans']], 'group.display':['畫面與燈光',['__screen','__hud','rgb']],
      'group.input':['操作與管理',['shortcuts','gamemode','__profiles']], 'group.system':['維護',['hhd','__diagnostics']],
      colorReading:'正在讀取螢幕調色…', colorApplied:'調色已套用並儲存', colorTitle:'螢幕色彩', colorStatus:'狀態', colorAppliedShort:'已套用', colorPending:'等待套用',
      colorEnable:'啟用螢幕調色', colorPreset:'預設', colorCustom:'自訂', colorCustomMsg:'已切換為自訂：所有滑桿均可調整', colorReload:'重新讀取調色狀態', colorHelpLabel:'說明',
      colorHelp:'適用於 SDR 遊戲；調色不會讓 LCD 取得 OLED 的純黑。原生預設可隨時還原。',
      'color.native':'原生 / 關閉', 'color.natural':'自然增強', 'color.vivid':'鮮豔（120 / 10）', 'color.soft':'柔和鮮豔',
      'color.saturation':'飽和度', 'color.contrast':'對比', 'color.vibrance':'自然飽和度', 'color.temperature':'色溫（正值偏暖）', 'color.gamma':'暗部亮度', 'color.black':'黑位', 'color.gain_r':'紅色增益', 'color.gain_g':'綠色增益', 'color.gain_b':'藍色增益',
      hudTitle:'效能監控', hudReading:'正在讀取 MangoHud…', hudRetry:'重試讀取監控', hudShow:'顯示效能監控', hudLive:'即時更新',
      hudAll:'顯示全部 {count} 項', hudCommon:'常用和已啟用的指標', hudHelp:'指標說明', hudHideHelp:'收起說明', hudReload:'重新讀取監控設定', colorOff:'已關閉',
      profileUnconfirmed:'設定尚未確認成功，請重新整理後再操作設定檔', profileSaved:'設定檔已儲存：', profileDone:'設定檔操作完成',
      profilesExisting:'已有設定檔', profilesApplyConfirm:'確認套用設定檔', profilesApply:'套用設定檔', profilesDeleteConfirm:'確認刪除設定檔', profilesDelete:'刪除設定檔',
      profilesName:'名稱（英文 / 數字 / 空格）', profilesSave:'儲存目前設定', profilesReplace:'確認覆寫「{name}」',
      confirmAction:'確認執行：', internalHint:'此項為後台內部資料，請在診斷頁查看。',
      diagTitle:'介面覆蓋', diagSchema:'目前設定定義', diagSections:' 項；', diagLeaves:' 個可見控制項（含不同模式分支）', diagVersion:'版本', diagMaintenance:'維護說明',
      diagMaintenanceNote:'內建自更新已替換為維護說明；啟動、充電燈效等進階項已保留。', unreadable:'不可讀', noReading:'暫無讀數', rereadHw:'重新讀取硬體',
      tdpReadback:'實際硬體上限', tdpReadbackSuffix:' W（持續 / 慢速 / 快速）', tdpTarget:'目標功耗',
      tdpTargetDesc:'調整即啟用自訂功耗；上限不等於整機即時耗電。', tdpPin15:'一鍵固定 15W', tdpBattery:'電池與充電',
      fansTitle:'風扇控制', fansRpm:'即時轉速', fansRpmUnit:' RPM', fansState:'狀態', fansUnavailable:'目前裝置沒有提供風扇控制',
      scGestures:'觸控手勢', scDisabled:'請先在系統操作中啟用觸控和手勢。', scSwipeUp:'從螢幕底部上劃',
      rgbTitle:'啟動與充電燈效',
    },
    en: {
      uiLanguage:'Plugin language', uiAuto:'Automatic', uiHelp:'Applies to the plugin and overlay controls. HHD provides device setting names and descriptions.',
      connecting:'Connecting to HHD…', connected:'HHD connected', applying:'Applying…', reread:'Reloaded daemon and hardware state',
      writing:'Writing…', accepted:'Accepted by the daemon; hardware status below', unconfirmed:'Not confirmed — refresh to verify',
      apiTimeout:'Plugin timed out; tap refresh to retry', apiFailed:'Decky backend call failed', apiInvalid:'HHD returned no valid result',
      reconnect:'Reconnect / Refresh', refresh:'Refresh status', back:'Back', backToModules:'‹ Modules', advanced:'Advanced',
      homeKicker:'Overview', homeCustom:'Custom', editOverview:'Edit overview', metricsTitle:'Overview metrics',
      metricsHelp:'Choose 2 to 4 metrics in display order. At four, switch one off to add another.', metricsReset:'Restore default metrics',
      'metric.gpu_temp':'GPU temp', 'metric.cpu_temp':'CPU temp', 'metric.ppt_pl1_spl':'PL1 sustained',
      'metric.ppt_pl2_sppt':'PL2 short term', 'metric.ppt_fppt':'FPPT peak', 'metric.fan_rpm':'Fans · RPM',
      'metric.battery_capacity':'Battery', 'metric.battery_status':'Charge status', 'metric.charge_limit':'Charge limit',
      'metric.battery_power_mw':'Battery draw', 'metric.battery_minutes':'Est. time left', dischargeOnly:'While discharging', minuteUnit:'min',
      'metric.tdp':'Custom target', 'metric.savedTdp':'Last custom target', noChargeLimit:'No limit',
      'battery.Charging':'Charging', 'battery.Discharging':'Discharging', 'battery.Not charging':'Not charging', 'battery.Full':'Full',
      'preset.quiet':'Quiet', 'preset.balanced':'Balanced', 'preset.performance':'Performance', 'preset.unknown':'Preset',
      homePresetNote:'In a preset, power limits may still show the last custom values.',
      homePillAria:'Power mode: {mode}. Open power settings',
      'mod.tdp':['Power & battery','TDP · charge limit'],
      'mod.__compute':['CPU / GPU','Frequency · boost · efficiency'],
      'mod.__fans':['Cooling fans','Auto cooling · fan curves'],
      'mod.rgb':['Lights','Color · brightness · effects'],
      'mod.__screen':['Screen color','Presets · saturation · contrast'],
      'mod.__hud':['Performance overlay','FPS · temperature · usage'],
      'mod.shortcuts':['Gestures & shortcuts','Swipe keyboard · touch'],
      'mod.gamemode':['System behavior','Power · touch'],
      'mod.hhd':['Daemon settings','Toggles · maintenance'],
      'mod.__profiles':['Profiles','Save · load · apply'],
      'mod.__diagnostics':['Diagnostics','Connection status · hardware readback'],
      'group.power':['Performance & battery',['tdp','__compute','__fans']], 'group.display':['Display & lighting',['__screen','__hud','rgb']],
      'group.input':['Input & management',['shortcuts','gamemode','__profiles']], 'group.system':['Maintenance',['hhd','__diagnostics']],
      colorReading:'Reading screen color…', colorApplied:'Color applied and saved', colorTitle:'Screen color', colorStatus:'Status', colorAppliedShort:'Applied', colorPending:'Pending',
      colorEnable:'Enable screen color', colorPreset:'Preset', colorCustom:'Custom', colorCustomMsg:'Switched to custom: all sliders unlocked', colorReload:'Reload color state', colorHelpLabel:'Notes',
      colorHelp:'For SDR games; color grading cannot give an LCD OLED-black. The native preset restores defaults at any time.',
      'color.native':'Native / Off', 'color.natural':'Natural boost', 'color.vivid':'Vivid (120 / 10)', 'color.soft':'Soft vivid',
      'color.saturation':'Saturation', 'color.contrast':'Contrast', 'color.vibrance':'Vibrance', 'color.temperature':'Temperature (warm = positive)', 'color.gamma':'Shadow brightness', 'color.black':'Black level', 'color.gain_r':'Red gain', 'color.gain_g':'Green gain', 'color.gain_b':'Blue gain',
      hudTitle:'Performance overlay', hudReading:'Reading MangoHud…', hudRetry:'Retry reading overlay', hudShow:'Show performance overlay', hudLive:'Live update',
      hudAll:'Show all {count} metrics', hudCommon:'Common and enabled metrics', hudHelp:'Metric details', hudHideHelp:'Hide details', hudReload:'Reload overlay settings', colorOff:'Off',
      profileUnconfirmed:'Settings not confirmed yet — refresh before using profiles', profileSaved:'Profile saved: ', profileDone:'Profile operation complete',
      profilesExisting:'Saved profiles', profilesApplyConfirm:'Confirm: apply profile', profilesApply:'Apply profile', profilesDeleteConfirm:'Confirm: delete profile', profilesDelete:'Delete profile',
      profilesName:'Name (letters / digits / spaces)', profilesSave:'Save current setup', profilesReplace:'Confirm overwrite of “{name}”',
      confirmAction:'Confirm: ', internalHint:'Internal daemon data. See the Diagnostics page.',
      diagTitle:'API coverage', diagSchema:'Current settings schema', diagSections:' sections; ', diagLeaves:' visible controls (all mode branches)', diagVersion:'Version', diagMaintenance:'Maintenance',
      diagMaintenanceNote:'The built-in self-update is replaced by maintenance notes; boot and charging lighting options are kept.', unreadable:'unreadable', noReading:'No reading', rereadHw:'Reload hardware readings',
      tdpReadback:'Actual hardware limits', tdpReadbackSuffix:' W (sustained / slow / fast)', tdpTarget:'Target power',
      tdpTargetDesc:'Adjusting switches to custom power; the limit is not whole-device live consumption.', tdpPin15:'Pin to 15 W', tdpBattery:'Battery & charging',
      fansTitle:'Fan control', fansRpm:'Live RPM', fansRpmUnit:' RPM', fansState:'Status', fansUnavailable:'This device exposes no fan control',
      scGestures:'Touch gestures', scDisabled:'Enable touch and gestures in System first.', scSwipeUp:'Swipe up from the bottom edge',
      rgbTitle:'Boot & charging lighting',
    },
  };
  const languageStorageKey='hhd-decky.uiLanguage';
  const uiLanguages=['auto','zh_CN','zh_TW','en'];
  function readLanguage() {
    try {
      const value=globalThis.localStorage?.getItem(languageStorageKey);
      if(uiLanguages.includes(value))return value;
    } catch { /* Storage can be disabled in the Steam webview. */ }
    return 'auto';
  }
  // HHD reports 'C' for English. 'system' follows the Steam webview.
  const langOf = state => {
    const configured=get(state,'hhd.settings.language','system');
    const locale=!configured||configured==='system'?globalThis.navigator?.language:configured;
    const tag=String(locale||'').toLowerCase().replace(/_/g,'-');
    if (/^zh-(tw|hk|mo|hant)/.test(tag))return 'zh_TW';
    return tag.startsWith('zh')?'zh_CN':'en';
  };
  const tr = (l, k) => (STR[l] && STR[l][k] !== undefined) ? STR[l][k] : STR.zh_CN[k];
  const controls = new Set(['bool', 'int', 'multiple', 'discrete', 'action', 'mode']);
  // Local panels read on demand. Keep live telemetry responsive, and poll
  // pages made up of infrequently changed settings only five times a minute.
  function pollDelay(category) {
    if(['__screen','__hud','__profiles'].includes(category))return 0;
    return ['rgb','shortcuts','gamemode','hhd'].includes(category)?12000:4000;
  }
  const get = (tree, path, fallback) => path.split('.').reduce((v, k) => v && v[k] !== undefined ? v[k] : undefined, tree) ?? fallback;
  function put(tree, path, value) {
    let n = tree; const p = path.split('.');
    for (let i = 0; i < p.length - 1; i++) n = n[p[i]] || (n[p[i]] = {});
    n[p[p.length - 1]] = value;
  }
  const copy = x => JSON.parse(JSON.stringify(x));
  const metricStorageKey='hhd-decky.metrics.v1';
  const defaultMetrics=['gpu_temp','cpu_temp','ppt_pl1_spl','fan_rpm'];
  const dischargeKeys=['battery_power_mw','battery_minutes'];
  const metricKeys=[...defaultMetrics,'battery_capacity',...dischargeKeys,'battery_status','charge_limit','ppt_pl2_sppt','ppt_fppt','tdp'];
  function validMetrics(keys) {
    return Array.isArray(keys)&&keys.length>=2&&keys.length<=4&&new Set(keys).size===keys.length&&keys.every(k=>metricKeys.includes(k));
  }
  function readMetrics() {
    try {
      const stored=JSON.parse(globalThis.localStorage?.getItem(metricStorageKey)||'null');
      if(validMetrics(stored))return stored;
    } catch { /* Ignore unavailable storage and corrupt preferences. */ }
    return defaultMetrics;
  }
  function sensor(value,min=0,max=Infinity) {
    if(typeof value!=='number'&&!(typeof value==='string'&&/^-?\d+$/.test(value.trim())))return null;
    const n=Number(value);
    return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
  }
  function overviewMetric(key,hw,state,t) {
    let label=t('metric.'+key),value,unit='';
    if(key==='cpu_temp'||key==='gpu_temp'){
      const raw=sensor(hw[key],-273150);
      value=raw===null?null:Math.round(raw/1000);
      unit='°C';
    }else if(key==='fan_rpm'){
      const fans=[0,1].map(index=>sensor(Array.isArray(hw.fan_rpm)?hw.fan_rpm[index]:null));
      value=fans.some(v=>v!==null)?fans.map(v=>v??'—').join(' / '):null;
    }else if(key==='battery_power_mw'){
      const mw=hw.battery_status==='Discharging'?sensor(hw[key],1,300000):null;
      value=mw===null?null:(mw/1000).toFixed(1);
      unit='W';
    }else if(key==='battery_minutes'){
      value=hw.battery_status==='Discharging'?sensor(hw[key],0,1440):null;
      unit=t('minuteUnit');
    }else if(key==='battery_status'){
      const status=hw.battery_status;
      value=['Charging','Discharging','Full','Not charging'].includes(status)?t('battery.'+status):null;
    }else if(key==='charge_limit'&&sensor(hw[key])===0&&get(state,'tdp.battery.charge_limit')==='disabled'){
      // The Ally reports a zero threshold when charging is unrestricted.
      value=t('noChargeLimit');
    }else if(key==='battery_capacity'||key==='charge_limit'){
      value=sensor(hw[key],key==='charge_limit'?1:0,100);
      unit='%';
    }else{
      value=key==='tdp'?sensor(get(state,'tdp.asus.tdp_v2.custom.tdp')):sensor(hw[key]);
      if(key==='tdp'&&get(state,'tdp.asus.tdp_v2.mode')!=='custom')label=t('metric.savedTdp');
      unit='W';
    }
    return {key,label,value:value===null?null:String(value),unit};
  }
  const iconPaths={tdp:'M13 2 5 14h6l-1 8 9-13h-7l1-7Z',__compute:'M7 7h10v10H7z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',__fans:'M12 12c-7-1-8-7-4-9 4-2 6 3 4 9Zm0 0c4-6 10-4 10 0s-5 5-10 0Zm0 0c3 6-1 11-5 8s-2-7 5-8Z',rgb:'M12 3C7 3 3 7 3 12s4 9 9 9h1a2 2 0 0 0 1-4 2 2 0 0 1 1-4h3c5 0 3-10-6-10Z M7 10h.01M10 6h.01M15 6h.01M18 9h.01',__screen:'M3 4h18v13H3z M8 21h8m-4-4v4',__hud:'M3 3v18h18M6 15l4-5 4 3 6-8',shortcuts:'M8 12V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v5l-4 5h-5l-7-8a2 2 0 0 1 3-2l1 1Z',gamemode:'M12 2v9M6 5a9 9 0 1 0 12 0',__profiles:'M4 4h16v16H4z M8 4v6h8V4M8 20v-6h8v6',hhd:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',__diagnostics:'M3 12h4l3-8 4 16 3-8h4'};
  const moduleIcon=id=>h('svg',{viewBox:'0 0 24 24',width:20,height:20,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:iconPaths[id]||iconPaths.hhd}));
  // Scoped styles: Steam still owns control layout and gamepad focus behavior.
  const css = `
    .hhd-panel { --hhd-accent:#8bbcff; --hhd-muted:#94a3b8; min-width:0; max-width:100%; box-sizing:border-box; padding:2px 12px 16px; overflow-wrap:anywhere; color:#edf3fc; }
    .hhd-status { display:flex; align-items:center; gap:7px; min-height:20px; margin-bottom:12px; font-size:11px; color:var(--hhd-muted); line-height:1.5; }
    .hhd-panel:not([data-hhd-page="home"]) .hhd-status { margin-bottom:4px; }
    .hhd-status-dot { width:6px; height:6px; border-radius:50%; background:#74d9b0; flex-shrink:0; }
    .hhd-status[data-error=true] { color:#ffb2a9; }
    .hhd-status[data-error=true] .hhd-status-dot { background:#ffb2a9; }
    .hhd-summary { padding:11px 13px 12px; margin-bottom:16px; border:1px solid #91bfff30; border-radius:13px; background:linear-gradient(120deg,#28436470,#19283d70); }
    .hhd-summary-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .hhd-kicker { font-size:12px; font-weight:600; color:#ceddf0; margin-right:auto; }
    .hhd-panel .hhd-summary-top button.hhd-mode.DialogButton { display:inline-flex; align-items:center; gap:4px; width:auto; min-width:0; max-width:100%; height:auto; min-height:30px; padding:4px 9px 4px 10px !important; margin:0; border:1px solid #91bfff40; border-radius:20px; background:#8bbcff14 !important; color:#bad6ff !important; font-size:11.5px; font-weight:600; line-height:1.4; white-space:nowrap; box-shadow:none; }
    .hhd-panel button.hhd-mode.DialogButton::after { content:'›'; font-size:12px; line-height:1; opacity:.7; }
    /* Steam adds 14px of horizontal button padding per side, leaving a 0px SVG. */
    .hhd-panel .hhd-summary-top button.hhd-edit.DialogButton { display:flex; align-items:center; justify-content:center; flex:0 0 30px; min-width:30px; width:30px; height:30px; box-sizing:border-box; padding:0 !important; margin:0; border:0; border-radius:8px; background:#8bbcff14 !important; color:#bad6ff !important; box-shadow:none; }
    .hhd-panel .hhd-edit svg { flex:none; width:16px; height:16px; }
    .hhd-panel .hhd-summary button.DialogButton:is(:hover,.gpfocus,:focus-visible) { background:#8bbcff26 !important; color:white !important; outline:2px solid #9fc9ff; outline-offset:1px; }
    .hhd-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); margin-top:10px; row-gap:12px; }
    .hhd-stat { min-width:0; display:flex; flex-direction:column; gap:3px; }
    .hhd-stat:nth-child(even) { border-left:1px solid #ffffff1f; padding-left:12px; }
    .hhd-stat:last-child:nth-child(odd) { grid-column:1/-1; }
    .hhd-stat-label { font-size:11px; color:#b4c4da; line-height:1.4; }
    .hhd-metric { display:flex; align-items:baseline; min-height:28px; font-size:23px; line-height:1.2; font-weight:650; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
    .hhd-metric[data-compact=true] { font-size:15px; line-height:1.75; letter-spacing:0; }
    .hhd-metric small { font-size:12px; font-weight:500; color:#b4c4da; letter-spacing:0; margin-left:4px; }
    .hhd-note { font-size:10.5px; line-height:1.5; color:#aabbd0; margin-top:9px; }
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
    .hhd-panel button.hhd-back.DialogButton { display:flex; align-items:center; gap:10px; padding:7px 10px !important; text-align:left; line-height:1.35; font-size:15px; font-weight:600; }
    .hhd-back svg { flex:none; }
    .hhd-help { font-size:12px; line-height:1.5; color:#b4c4da; margin:0 0 8px; }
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
  // Mirrors renderNode's visibility rules so the advanced toggle only appears
  // where toggling it would actually add or remove a control.
  function hasAdvancedTag(n) {
    if(!n || typeof n!=='object')return false;
    const tags=n.tags||[];
    if(tags.includes('hidden')||tags.includes('hide'))return false;
    if(tags.includes('advanced')||tags.includes('expert'))return true;
    return [...Object.values(n.children||{}),...Object.values(n.modes||{})].some(hasAdvancedTag);
  }
  return D.definePlugin(server => {
    const api = async (method,args={}) => {
      let timeout;
      const r = await Promise.race([
        server.callPluginMethod(method,args),
        new Promise((_,reject) => {timeout=setTimeout(() => reject(Error(t('apiTimeout'))), 12000);})
      ]).finally(()=>clearTimeout(timeout));
      if (!r.success) throw Error(r.result || t('apiFailed'));
      if (!r.result || !r.result.ok) throw Error(r.result?.error || t('apiInvalid'));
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
    const saved=globalThis.__hhdNativeState||(globalThis.__hhdNativeState={data:null,error:'',status:STR.zh_CN.connecting,category:'__home',advanced:false,busy:false,armed:'',profiles:[],profile:'',name:'My 15W'});
    if(typeof saved.name!=='string')saved.name='My 15W';
    if(saved.category==='controllers')saved.category='__home';
    if(!uiLanguages.includes(saved.uiLanguage))saved.uiLanguage=readLanguage();
    if(!validMetrics(saved.metrics))saved.metrics=readMetrics();
    const language=()=>saved.uiLanguage==='auto'?langOf(saved.data?.state):saved.uiLanguage;
    const t=k=>tr(language(),k);
    const modulesOf=()=>Object.keys(STR.zh_CN).filter(k=>k.startsWith('mod.')).map(k=>{const [title,note]=t(k);return [k.slice(4),title,note];});
    const groupsOf=()=>Object.keys(STR.zh_CN).filter(k=>k.startsWith('group.')).map(k=>t(k));
    const findModule=id=>id==='__overview'?['__overview',t('metricsTitle'),t('metricsHelp')]:modulesOf().find(m=>m[0]===id);
    const listeners=new Set();
    const setData=v=>{if(saved.data===v)return;saved.data=v;listeners.forEach(fn=>fn());};
    const setError=v=>{if(saved.error===v)return;saved.error=v;listeners.forEach(fn=>fn());};
    const setStatus=v=>{if(saved.status===v)return;saved.status=v;listeners.forEach(fn=>fn());};
    const setCategory=v=>{saved.category=v;listeners.forEach(fn=>fn());};
    const setAdvanced=v=>{saved.advanced=v;listeners.forEach(fn=>fn());};
    const setBusy=v=>{saved.busy=v;listeners.forEach(fn=>fn());};
    const setArmed=v=>{saved.armed=v;listeners.forEach(fn=>fn());};
    const setProfiles=v=>{
      saved.profiles=v;
      if(saved.profile&&!v.includes(saved.profile)){saved.profile='';saved.armed='';}
      listeners.forEach(fn=>fn());
    };
    const setProfile=v=>{if(saved.profile!==v)saved.armed='';saved.profile=v;listeners.forEach(fn=>fn());};
    const setName=v=>{if(saved.name!==v)saved.armed='';saved.name=v;listeners.forEach(fn=>fn());};
    const queued=new Map();
    let current=saved.data,writeTimer=null,writing=false,profilePending=false;
    const install=d=>{current=d;setData(d);};
    // Decky RPCs cannot be cancelled. An edit or panel unmount retires a poll
    // so its result, error and cleanup cannot affect a newer request.
    let activeRead=null,profileListRead=null;
    const refresh=(manual=false)=>{if(!profilePending)return readSnapshot(manual);};
    async function readSnapshot(manual) {
      if(writing || queued.size || activeRead)return;
      const read={},previous=current;
      activeRead=read;
      try {
        const response=await api('snapshot',{known_version:previous?.settings?previous.state?.version:undefined});
        if(activeRead!==read)return;
        if(!response.state||typeof response.state!=='object'||Array.isArray(response.state))throw Error(t('apiInvalid'));
        const d={...previous,...response};
        // Backend time advances on every read; only publish visible changes.
        const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
        if(!previous||!['state','hardware','settings','sections'].every(key=>equal(previous[key],d[key])))install(d);
        setError('');if(manual)setStatus(t('reread'));
        return d;
      }
      catch(e){if(activeRead===read)setError(e.message);}
      finally {if(activeRead===read)activeRead=null;}
    }
    async function flush() {
      if(writing || !queued.size)return;
      const changes=[...queued].map(([path,value])=>({path,value}));
      queued.clear();writing=true;
      setBusy(true);setStatus(t('writing'));setError('');
      try {
        const d=await api('apply',{changes});
        // Do not overwrite a second slider change queued while the first request was in flight.
        queued.forEach((value,path)=>put(d.state,path,value));
        install(d);setStatus(t('accepted'));
      } catch(e) {setError(e.message);setStatus(t('unconfirmed'));}
      finally {
        writing=false;
        if(!profilePending)setBusy(false);
        if(queued.size)scheduleFlush(100);
      }
    }
    function scheduleFlush(delay) {
      clearTimeout(writeTimer);
      writeTimer=setTimeout(flush,delay);
    }
    function change(path,value) {
      activeRead=null;
      // Wattage requests force custom mode on the backend. A later preset
      // supersedes a slider edit that hasn't been sent to the hardware yet.
      if(path==='tdp.asus.tdp_v2.mode'&&value!=='custom')queued.delete('tdp.asus.tdp_v2.custom.tdp');
      const customTdp=path==='tdp.asus.tdp_v2.custom.tdp';
      if(customTdp)queued.set('tdp.asus.tdp_v2.mode','custom');
      queued.set(path,value);
      if(current){
        const d={...current,state:copy(current.state)};
        if(customTdp)put(d.state,'tdp.asus.tdp_v2.mode','custom');
        put(d.state,path,value);install(d);
      }
      scheduleFlush(300);
    }
    // Closing the Quick Access menu destroys component refs, not the backend
    // write. Reopened panels must read after their prior instance's writes.
    function serialApi(method) {
      let tail=Promise.resolve();
      return args=>{
        const result=tail.then(()=>api(method,args));
        tail=result.catch(()=>{});
        return result;
      };
    }
    const colorApi=serialApi('color'),hudApi=serialApi('hud');
    function ColorPanel({advanced=false}={}) {
      const [color,setColor]=R.useState(null),[message,setMessage]=R.useState(t('colorReading'));
      const pending=R.useRef({}),timer=R.useRef(null),revision=R.useRef(0);
      const load=async(failure='')=>{
        const id=++revision.current;
        try {
          const d=await colorApi();
          if(id===revision.current){setColor(d);setMessage(failure||d.error||'');}
        } catch(e) {if(id===revision.current)setMessage(failure||e.message);}
      };
      async function flush() {
        if(!Object.keys(pending.current).length)return;
        const args=pending.current,id=++revision.current;
        pending.current={};
        try {
          const d=await colorApi(args);
          if(id===revision.current){setColor(d);setMessage(d.error||(d.enabled?t('colorApplied'):''));}
        } catch(e) {if(id===revision.current)await load(e.message);}
      }
      function send(args) {
        revision.current++;
        pending.current={...pending.current,...args, ...(args.changes?{changes:{...pending.current.changes,...args.changes}}:{})};
        if(args.preset)pending.current={preset:args.preset};
        if(args.enabled!==undefined)delete pending.current.preset;
        clearTimeout(timer.current);timer.current=setTimeout(flush,args.changes?300:0);
        if(args.changes)setColor(c=>({...c,color:{...c.color,...args.changes}}));
      }
      const [manual,setManual]=R.useState(false);
      R.useEffect(()=>{load();return()=>{clearTimeout(timer.current);flush();revision.current++;};},[]);
      if(!color)return field(t('colorTitle'),message,'color-loading');
      const names={native:t('color.native'),natural:t('color.natural'),vivid:t('color.vivid'),soft:t('color.soft')};
      const labels={saturation:t('color.saturation'),contrast:t('color.contrast'),vibrance:t('color.vibrance'),temperature:t('color.temperature'),gamma:t('color.gamma'),black:t('color.black'),gain_r:t('color.gain_r'),gain_g:t('color.gain_g'),gain_b:t('color.gain_b')};
      const neutral={saturation:100,contrast:0,vibrance:0,temperature:0,gamma:0,black:0,gain_r:100,gain_g:100,gain_b:100};
      const presets={natural:{saturation:110,contrast:5},vivid:{saturation:120,contrast:10},soft:{saturation:110,contrast:5,vibrance:15}};
      const matches=k=>k==='native'?!color.enabled:color.enabled&&Object.entries({...neutral,...presets[k]}).every(([f,v])=>color.color[f]===v);
      const selected=manual&&color.enabled?'custom':Object.keys(names).find(matches)||'custom';
      // Custom keeps the current values. Only enable the filter if it was off.
      function choose(o) {
        if(o.data==='custom'){
          setManual(true);
          if(!color.enabled)send({enabled:true});
          else setMessage(t('colorCustomMsg'));
          return;
        }
        setManual(false);send({preset:o.data});
      }
      return h(D.PanelSection,null,
        field(t('colorStatus'),message||color.error||(!color.enabled?t('colorOff'):color.applied?t('colorAppliedShort'):t('colorPending')),'color-status'),
        h(D.ToggleField,{label:t('colorEnable'),checked:color.enabled,disabled:!color.supported,onChange:v=>{if(!v)setManual(false);send({enabled:!!v});}}),
        h(D.DropdownItem,{label:t('colorPreset'),rgOptions:[...Object.entries(names).map(([data,label])=>({data,label})),{data:'custom',label:t('colorCustom')}],selectedOption:selected,disabled:!color.supported,onChange:choose}),
        ...Object.entries(labels).filter(([key])=>advanced||manual||selected==='custom'||['saturation','contrast','vibrance'].includes(key)).map(([key,label])=>h(D.PanelSectionRow,{key:'color-'+key},h(D.SliderField,{label,value:color.color[key],min:color.ranges[key][0],max:color.ranges[key][1],step:1,showValue:true,disabled:!color.supported||!color.enabled,onChange:v=>send({changes:{[key]:Math.round(v)}})}))),
        button({onClick:()=>{clearTimeout(timer.current);flush();load();}},t('colorReload')),
        field(t('colorHelpLabel'),t('colorHelp'),'color-help'));
    }
    function HudPanel() {
      const [hud,setHud]=R.useState(null),[error,setHudError]=R.useState(''),[pending,setPending]=R.useState(false);
      const [showAll,setShowAll]=R.useState(false),[showHelp,setShowHelp]=R.useState(false);
      // Keep enabled extras in the short list until this visit ends, so
      // switching one off doesn't remove the gamepad's focused control.
      const visible=R.useRef(new Set(['fps','mako_fps','frametime','frame_timing','cpu_stats','cpu_temp',
        'gpu_stats','gpu_temp','ram','vram','battery','battery_watt','battery_time','rog_fans']));
      const revision=R.useRef(0);
      const languageKey=language();
      const send=async args=>{
        const id=++revision.current;
        setPending(true);setHudError('');
        try {
          const d=await hudApi({...args,locale:languageKey});
          if(id===revision.current){
            for(const [key,on] of Object.entries(d.selected))if(on)visible.current.add(key);
            setHud(d);
          }
        } catch(e) {if(id===revision.current)setHudError(e.message);}
        finally {if(id===revision.current)setPending(false);}
      };
      const load=()=>send({});
      R.useEffect(()=>{load();return()=>{revision.current++;};},[languageKey]);
      if(!hud)return h('div',null,field(t('hudTitle'),error||t('hudReading'),'hud-loading'),error?button({onClick:load},t('hudRetry')):null);
      const total=hud.groups.reduce((count,g)=>count+g.items.length,0);
      const groups=hud.groups.map(g=>({...g,items:g.items.filter(i=>showAll||visible.current.has(i.key))})).filter(g=>g.items.length);
      const canFilter=showAll||groups.reduce((count,g)=>count+g.items.length,0)<total;
      return h('div',{'data-hhd-hud':true},
        error?h('div',{role:'alert',style:{color:'#ffb2a9',overflowWrap:'anywhere'}},error):null,
        h(D.PanelSection,null,
          h(D.PanelSectionRow,null,h(D.ToggleField,{label:t('hudShow'),checked:hud.enabled,disabled:pending,onChange:v=>send({enabled:!!v})})),
          canFilter?h(D.PanelSectionRow,{key:'filter'},h(D.ToggleField,{label:t('hudAll').replace('{count}',total),
            description:showAll?undefined:t('hudCommon'),checked:showAll,onChange:setShowAll})):null),
        ...groups.map(group=>h(D.PanelSection,{key:group.title,title:group.title},...group.items.map(item=>
          h(D.PanelSectionRow,{key:item.key},h(D.ToggleField,{label:item.label,checked:!!hud.selected[item.key],
            disabled:pending,onChange:v=>send({changes:{[item.key]:!!v}})}))))),
        h(D.PanelSection,{key:'tools'},
          hud.notice?button({'data-hhd-hud-help':true,'aria-expanded':showHelp,onClick:()=>setShowHelp(!showHelp)},showHelp?t('hudHideHelp'):t('hudHelp')):null,
          showHelp?field(t('hudLive'),hud.notice,'hud-help'):null,
          button({'data-hhd-hud-reload':true,disabled:pending,onClick:load},t('hudReload'))));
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
      const [uiLanguage,setUiLanguage]=R.useState(saved.uiLanguage);
      const [metrics,setMetrics]=R.useState(saved.metrics);
      function chooseMetrics(next) {
        if(!validMetrics(next))return;
        saved.metrics=next;
        setMetrics(next);
        try { globalThis.localStorage?.setItem(metricStorageKey,JSON.stringify(next)); }
        catch { /* The menu can retain a session-only choice. */ }
      }
      function chooseLanguage({data:value}) {
        if(!uiLanguages.includes(value)||value===saved.uiLanguage)return;
        saved.uiLanguage=value;
        setUiLanguage(value);
        setStatus(t('connected'));
        try { globalThis.localStorage?.setItem(languageStorageKey,value); }
        catch { /* Keep the selection in memory when storage is unavailable. */ }
      }
      const pageRoot=R.useRef(null);
      // Only move focus on page entry. Polling and dropdown dismissal must not
      // steal focus from the control the user is adjusting.
      R.useEffect(()=>{
        const homeFocus=saved.lastModule==='__overview'?'[data-hhd-edit]':'[data-hhd-module="'+(saved.lastModule||'tdp')+'"]';
        const selector=category==='__home'?homeFocus:'[data-hhd-back]';
        pageRoot.current?.querySelector(selector)?.focus();
      },[category,!!data]);
      R.useEffect(()=>{
        const sync=()=>{localData(saved.data);localError(saved.error);localStatus(saved.status);localCategory(saved.category);localAdvanced(saved.advanced);localBusy(saved.busy);localArmed(saved.armed);localProfiles(saved.profiles);localProfile(saved.profile);localName(saved.name);};
        listeners.add(sync);sync();refresh(true);
        return()=>{
          listeners.delete(sync);
          if(!listeners.size){
            // Profile readback belongs to the write and must survive closing QAM.
            if(!profilePending)activeRead=null;
            saved.armed='';
          }
        };
      },[]);
      const pollMs=pollDelay(category);
      R.useEffect(()=>{
        if(!pollMs)return;
        const interval=setInterval(()=>refresh(),pollMs);
        return()=>clearInterval(interval);
      },[pollMs]);
      async function loadProfiles() {
        const read={};
        profileListRead=read;
        try {
          const d=await api('profiles');
          if(profileListRead===read){
            if(!Array.isArray(d.result))throw Error(t('apiInvalid'));
            setProfiles(d.result);
          }
        } catch(e) {if(profileListRead===read)setError(e.message);}
        finally {if(profileListRead===read)profileListRead=null;}
      }
      R.useEffect(()=>{
        if(category!=='__profiles')return;
        if(!profilePending)loadProfiles();
        return()=>{if(!profilePending)profileListRead=null;};
      },[category]);
      async function profileAction(operation) {
        if(profilePending)return;
        const chosen=operation==='set'?name:profile;
        const action='profile:'+operation;
        const needsConfirm=operation!=='set'||profiles.includes(chosen);
        if(needsConfirm && armed!==action){setArmed(action);return;}
        activeRead=null;profileListRead=null;profilePending=true;
        setArmed('');setBusy(true);
        try {
          clearTimeout(writeTimer);
          await flush();
          while(writing||queued.size)await new Promise(r=>setTimeout(r,50));
          if(saved.error)throw Error(t('profileUnconfirmed'));
          // This page pauses polling. A cached value (even one confirmed on the
          // last mount) may have changed in HHD or another device control.
          const snapshot=operation==='set'?await readSnapshot(false):null;
          if(operation==='set'&&!snapshot?.state)return;
          await api('profiles',{operation,name:chosen,state:snapshot?.state??null,confirmed:needsConfirm});
          setStatus(operation==='set'?t('profileSaved')+chosen:t('profileDone'));setError('');
          await loadProfiles();if(operation==='set')setProfile(chosen);if(operation==='del')setProfile('');
          if(operation==='apply')await readSnapshot(true);
        }
        catch(e){setError(e.message);if(operation==='set')await loadProfiles();}
        finally{profilePending=false;setBusy(false);}
      }
      function renderNode(n,path,depth=0) {
        if(!n || typeof n!=='object')return null;
        const tags=n.tags||[];
        if(tags.includes('hidden')||tags.includes('hide'))return null;
        if(!advanced&&(tags.includes('advanced')||tags.includes('expert')))return null;
        const value=get(data.state,path,n.default),label=n.title||path.split('.').pop();
        const help=[n.hint,advanced&&tags.includes('expert')?t('advanced'):null].filter(Boolean).join(' ');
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
          if(maintenance.has(path))return field(label,maintenanceNote(language()),path);
          return h(D.PanelSectionRow,{key:path},button({description:help,layout:'below',disabled:busy,onClick:()=>{if(armed===path){setArmed('');change(path,true);}else setArmed(path);}},armed===path?t('confirmAction')+label:label));
        }
        if(n.type==='display')return value===undefined||value===null||value===''?null:field(label,String(value),path);
        if(n.type==='version')return null;
        return field(label,t('internalHint'),path);
      }
      const top=[h('style',{key:'styles'},css),h('div',{key:'status',role:error?'alert':'status',className:'hhd-status','data-error':!!error,title:error||status},h('span',{className:'hhd-status-dot'}),error||(!data?t('connecting'):busy?t('applying'):category==='__home'?t('connected'):status)),error?button({key:'retry',onClick:()=>refresh(true)},t('reconnect')):null];
      if(!data)return h('div',null,top);
      const navigate=page=>{if(page!=='__home')saved.lastModule=page;setCategory(page);setArmed('');};
      const hw=data.hardware||{};
      const activeModule=findModule(category);
      if(!activeModule) {
        const tdpMode=get(data.state,'tdp.asus.tdp_v2.mode');
        const customTdp=sensor(get(data.state,'tdp.asus.tdp_v2.custom.tdp'));
        const custom=tdpMode==='custom';
        const modeTitle=data.settings.tdp?.asus?.children?.tdp_v2?.modes?.[tdpMode]?.title;
        const presetName=custom?t('homeCustom'):modeTitle||t('preset.'+tdpMode)||t('preset.unknown');
        const modeLabel=custom&&customTdp!==null?presetName+' '+customTdp+' W':presetName;
        // Presets switch thermal policy and can leave the last custom values
        // in the power registers. Never present those as live consumption.
        const readings=metrics.map(key=>overviewMetric(key,hw,data.state,t));
        const showNote=!custom&&readings.some(item=>item.key.startsWith('ppt_')&&item.value!==null);
        top.push(h('div',{key:'summary',className:'hhd-summary'},
          h('div',{className:'hhd-summary-top'},h('div',{className:'hhd-kicker'},t('homeKicker')),
            data.settings.tdp?h(D.DialogButton,{className:'hhd-mode','data-hhd-mode':tdpMode||'','data-hhd-watts':custom?'custom':'preset',
              'aria-label':t('homePillAria').replace('{mode}',modeLabel),onClick:()=>navigate('tdp')},
              ...(custom&&customTdp!==null?[h('span',null,presetName),String(customTdp),h('small',null,'W')]:[presetName])):null,
            h(D.DialogButton,{className:'hhd-edit','data-hhd-edit':true,'aria-label':t('editOverview'),title:t('editOverview'),onClick:()=>navigate('__overview')},
              h('svg',{viewBox:'0 0 24 24',width:16,height:16,fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
                h('path',{d:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4'})))),
          h('div',{className:'hhd-metrics'},...readings.map(({key,label,value,unit})=>
            h('div',{key,className:'hhd-stat','data-hhd-metric':key},
              h('div',{className:'hhd-stat-label'},label),
              h('div',{className:'hhd-metric','data-compact':key==='battery_status'||key==='fan_rpm',
                'data-hhd-temperature':key==='gpu_temp'||undefined},value??'—',unit&&value!==null?h('small',null,unit):null)))),
          showNote?h('div',{className:'hhd-note'},t('homePresetNote')):null));
        const modules=modulesOf(),groups=groupsOf();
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
      // Several groups have visibility rules outside HHD's schema tags.
      const hasAdvanced=(category==='tdp'&&(
          Object.keys(data.settings.tdp?.asus?.children||{}).some(k=>!['tdp_v2','fan'].includes(k))
          ||Object.keys(data.settings.tdp||{}).some(k=>!['asus','battery','amd_energy'].includes(k))))
        || (category==='hhd'&&Object.values(data.settings.hhd||{}).some(hasAdvancedTag))
        || (category==='shortcuts'&&Object.entries(data.settings.shortcuts||{}).some(([key,node])=>
          !['keyboard','touchscreen'].includes(key)&&node&&!(node.tags||[]).some(tag=>tag==='hidden'||tag==='hide')));
      const advancedSwitch=hasAdvanced?h(D.PanelSectionRow,{key:'advanced'},h(D.ToggleField,{label:t('advanced'),checked:advanced,onChange:setAdvanced})):null;
      top.push(h(D.PanelSection,{key:'nav'},h(D.PanelSectionRow,null,
        button({'data-hhd-back':true,className:'hhd-back','aria-label':activeModule[1]+' · '+t('back'),title:t('backToModules'),onClick:()=>navigate('__home')},
          h('svg',{viewBox:'0 0 20 20',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
            h('path',{d:'M12 4 6 10l6 6'})),activeModule[1])),
        category==='__overview'?h('div',{className:'hhd-help'},activeModule[2]):null,
        category==='hhd'?advancedSwitch:null));
      if(category==='__overview') {
        top.push(h(D.PanelSection,{key:'metrics',title:t('homeKicker')+' · '+metrics.length+' / 4'},
          ...metricKeys.map(key=>{
            const {label,value,unit}=overviewMetric(key,hw,data.state,t);
            const checked=metrics.includes(key);
            const inactive=dischargeKeys.includes(key)&&['Charging','Full','Not charging'].includes(hw.battery_status);
            const disabled=checked?metrics.length===2:metrics.length===4||(value===null&&!inactive);
            return h(D.PanelSectionRow,{key:'metric-'+key},h(D.ToggleField,{
              label,checked,disabled,description:value===null?t(inactive?'dischargeOnly':'noReading'):value+(unit?' '+unit:''),
              onChange:on=>{
                if(!disabled&&on!==checked)chooseMetrics(on?[...metrics,key]:metrics.filter(item=>item!==key));
              }}));
          }),
          button({'data-hhd-metrics-reset':true,onClick:()=>chooseMetrics(defaultMetrics)},t('metricsReset'))));
      } else if(category==='__hud') {
        top.push(h(HudPanel,{key:'performance-hud'}));
      } else if(category==='__screen') {
        top.push(h(ColorPanel,{key:'screen-color',advanced}));
      } else if(category==='__profiles') {
        const selected=!!profile&&profiles.includes(profile);
        top.push(h(D.PanelSection,{key:'profiles'},
          profiles.length?h(D.DropdownItem,{label:t('profilesExisting'),rgOptions:profiles.map(p=>({data:p,label:p})),selectedOption:profile,disabled:busy,onChange:o=>setProfile(o.data)}):null,
          selected?button({disabled:busy,onClick:()=>profileAction('apply')},armed==='profile:apply'?t('profilesApplyConfirm'):t('profilesApply')):null,
          selected?button({disabled:busy,onClick:()=>profileAction('del')},armed==='profile:del'?t('profilesDeleteConfirm'):t('profilesDelete')):null,
          h(D.TextField,{label:t('profilesName'),value:name,disabled:busy,onChange:e=>setName(typeof e==='string'?e:e.currentTarget?.value??e.target?.value??'')}),
          button({disabled:busy||!name.trim(),onClick:()=>profileAction('set')},
            armed==='profile:set'?t('profilesReplace').replace('{name}',name):t('profilesSave'))));
      } else if(category==='__diagnostics') {
        const leaves=allLeaves(data.settings),visible=leaves.filter(x=>!['hidden','hide'].some(t=>(x.node.tags||[]).includes(t)));
        top.push(h(D.PanelSection,{title:t('diagTitle'),key:'coverage'},field(t('diagSchema'),leaves.length+t('diagSections')+visible.filter(x=>controls.has(x.type)).length+t('diagLeaves'),'count'),field(t('diagVersion'),String(data.state.version),'version'),field(t('diagMaintenance'),t('diagMaintenanceNote'),'maintenance')));
        Object.entries(data.hardware||{}).forEach(([k,v])=>top.push(field(k,Array.isArray(v)?v.join(' / '):String(v??t('unreadable')),k)));
        leaves.filter(x=>['hidden','hide'].some(t=>(x.node.tags||[]).includes(t))).forEach(x=>top.push(field(x.path,String(get(data.state,x.path,t('noReading'))),x.path)));
        top.push(h(D.PanelSection,{key:'refresh'},button({onClick:()=>refresh(true)},t('rereadHw'))));
      } else if(category==='tdp') {
        const asus=data.settings.tdp?.asus?.children||{};
        const tdp=asus.tdp_v2;
        const custom=tdp?.modes?.custom?.children;
        if(custom?.tdp) {
          const isCustom=get(data.state,'tdp.asus.tdp_v2.mode')==='custom';
          const watts=custom.tdp;
          top.push(h(D.PanelSection,{key:'power'},
            renderNode({...tdp,modes:Object.fromEntries(Object.entries(tdp.modes).map(([k,v])=>[k,{...v,children:{}}]))},'tdp.asus.tdp_v2'),
            h(D.PanelSectionRow,{key:'tdp.asus.tdp_v2.custom.tdp'},h(D.SliderField,{
              label:t(isCustom?'tdpTarget':'metric.savedTdp'),value:get(data.state,'tdp.asus.tdp_v2.custom.tdp',watts.default??15),
              min:watts.min,max:watts.max,step:watts.step||1,showValue:true,valueSuffix:' W',description:t('tdpTargetDesc'),
              onChange:v=>change('tdp.asus.tdp_v2.custom.tdp',Math.round(v))})),
            field(t('tdpReadback'),[hw.ppt_pl1_spl,hw.ppt_pl2_sppt,hw.ppt_fppt].map(x=>x??'?').join(' / ')+t('tdpReadbackSuffix'),'power-readback'),
            !isCustom?h('div',{className:'hhd-help'},t('homePresetNote')):null,
            watts.min<=15&&watts.max>=15?h(D.PanelSectionRow,null,button({disabled:busy,onClick:()=>{
              if(custom.boost)change('tdp.asus.tdp_v2.custom.boost',false);
              change('tdp.asus.tdp_v2.custom.tdp',15);
            }},t('tdpPin15'))):null,
            renderNode(custom.boost,'tdp.asus.tdp_v2.custom.boost')));
        }else if(tdp)top.push(renderNode(tdp,'tdp.asus.tdp_v2'));
        const battery=['battery_capacity',...dischargeKeys].map(k=>overviewMetric(k,hw,data.state,t)).filter(x=>x.value!==null);
        if(data.settings.tdp?.battery||battery.length)top.push(h(D.PanelSection,{key:'battery',title:t('tdpBattery')},
          battery.length?field(overviewMetric('battery_status',hw,data.state,t).value||t('metric.battery_capacity'),
            battery.map(x=>(x.key==='battery_minutes'?'≈ ':'')+x.value+' '+x.unit).join(' · '),'battery-live'):null,
          renderNode(data.settings.tdp?.battery,'tdp.battery')));
        if(advancedSwitch)top.push(h(D.PanelSection,{key:'advanced-power'},advancedSwitch));
        if(advanced)Object.entries(asus).filter(([k])=>!['tdp_v2','fan'].includes(k)).forEach(([k,n])=>top.push(renderNode(n,'tdp.asus.'+k)));
        if(advanced)Object.entries(data.settings.tdp||{}).filter(([k])=>!['asus','battery','amd_energy'].includes(k)).forEach(([k,n])=>top.push(renderNode(n,'tdp.'+k)));
      } else if(category==='__fans') {
        const n=data.settings.tdp?.asus?.children?.fan;
        top.push(h(D.PanelSection,{key:'fan',title:t('fansTitle')},field(t('fansRpm'),(hw.fan_rpm||[]).join(' / ')+t('fansRpmUnit'),'fans'),n?renderNode(n,'tdp.asus.fan'):field(t('fansState'),t('fansUnavailable'),'fan-unavailable')));
      } else if(category==='__compute') {
        if(data.settings.tdp?.amd_energy)top.push(h(D.PanelSection,{key:'compute'},renderNode(data.settings.tdp.amd_energy,'tdp.amd_energy')));
      } else if(category==='shortcuts') {
        const touch=data.settings.shortcuts?.touchscreen;
        if(touch){
          const display=data.state.gamemode?.display;
          const {bottom,...rest}=touch.children||{};
          top.push(h(D.PanelSection,{key:'touchscreen',title:t('scGestures')},
            display?.touchscreen_disable||display?.gestures_disable?h('div',{className:'hhd-help'},t('scDisabled')):null,
            renderNode({...touch,tags:[...(touch.tags||[]),'hide-title'],
              children:bottom?{bottom:{...bottom,title:t('scSwipeUp')},...rest}:rest},'shortcuts.touchscreen')));
        }
        if(advancedSwitch)top.push(h(D.PanelSection,{key:'advanced-shortcuts'},advancedSwitch));
        Object.entries(data.settings.shortcuts||{}).filter(([key])=>key!=='touchscreen'&&(key==='keyboard'||advanced)).forEach(([key,n])=>
          top.push(h(D.PanelSection,{key},renderNode(n,'shortcuts.'+key))));
      } else {
        if(category==='hhd')top.push(h(D.PanelSection,{key:'plugin-language'},
          h(D.DropdownItem,{label:t('uiLanguage'),description:t('uiHelp'),selectedOption:uiLanguage,
            rgOptions:[{data:'auto',label:t('uiAuto')},{data:'zh_CN',label:'简体中文'},{data:'zh_TW',label:'繁體中文'},{data:'en',label:'English'}],
            onChange:chooseLanguage})));
        Object.entries(data.settings[category]||{}).forEach(([k,n])=>top.push(h(D.PanelSection,{key:k},renderNode(n,category+'.'+k))));
        if(category==='rgb') {
          const lighting=[];
          Object.entries(data.settings.controllers||{}).forEach(([device,n])=>{
            for(const key of ['rgb_boot','rgb_charging'])if(n.children?.[key])lighting.push(renderNode({...n.children[key],tags:(n.children[key].tags||[]).filter(t=>t!=='advanced')},'controllers.'+device+'.'+key));
          });
          if(lighting.length)top.push(h(D.PanelSection,{key:'device-lighting',title:t('rgbTitle')},lighting));
        }
      }
      if(!['__profiles','__diagnostics','__screen','__hud'].includes(category))top.push(h(D.PanelSection,{key:'refresh'},h(D.PanelSectionRow,null,button({disabled:busy,onClick:()=>refresh(true)},t('refresh')))));
      return h('div',{ref:pageRoot,'data-hhd-page':category,className:'hhd-panel'},
        h(D.Focusable,{onCancelActionDescription:t('back'),onCancelButton:event=>{
          event.preventDefault();event.stopPropagation();navigate('__home');
        }},top));
    }
    return {
      title:h('div',{className:D.staticClasses.Title,style:{fontSize:17,lineHeight:1.35,whiteSpace:'nowrap'}},'Handheld Daemon'),
      content:h(Content),icon:logo(),
      onDismount(){
        colorDisposed=true;colorRestorePending=false;
        for(const hook of colorHooks){
          try{hook?.unregister();}catch(e){console.warn('[HHD color] unregister',e.message);}
        }
      }
    };
  });
})(DFL, SP_REACT);
