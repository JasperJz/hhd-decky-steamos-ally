# 修改与优化计划（2026-11-23）

依据：全量代码审读（index.js / main.py / performance_hud.py / mako_hud.py / screen_color.py）+ 真机验证（ROG Ally，HHD 4.1.12 / API v5，设备当前为未发布的 local.3 中间包，工作区版本 0.3.0 未部署）。
复审记录（2026-11-23 第二轮，对照代码与真机逐条核查）：见文末「复审修正」。
原则：先修行为 bug，再做功能增强，最后做改版与 i18n；每阶段独立可测、可部署、可回滚。

---

## P0 快速修复包（半天～1 天）

| 编号 | 问题 | 现状位置 | 修改方案 | 验收标准 |
|---|---|---|---|---|
| F1 | 主界面「自定义/预设模式」胶囊不可点 | index.js:309 纯 span 无 onClick | 胶囊改为可点：onClick → `navigate('tdp')`；样式加 hover/焦点态 | 真机 QAM 中按 A 键胶囊跳转功耗页；test_frontend.js 增加 home 胶囊回调断言 |
| F2 | ColorPanel 预设「自定义」选中无动作 | index.js:211 `if(o.data!=='custom')send(...)` | 现状核实：第 207 行 `selected` 已能在滑块不匹配任何预设时回落到 'custom'，**下拉显示是真实的**，缺的只是 onChange 动作。修改：选「自定义」= 清除预设锁定（不再写 preset，滑块即当前值）；选中态与实际状态保持一致 | 选自定义后拖动滑块仅写对应参数；预设徽标消失；测试覆盖该分支 |
| F3 | 高级选项开关在无 advanced 项页面是死开关 | index.js:327 对所有非排除页渲染 | **复审修正：死开关是 5 页不是 3 页**（见文末表）。渲染前统计当前 category 子树中被 advanced 过滤的节点数 n：n=0 不渲染开关；n>0 标签显示「高级选项 (n)」。注意 tdp 页的开关是 index.js 代码门控（第 349/352 行）而非 schema 标签，统计时需包含代码门控项 | __compute/__fans/rgb/shortcuts/gamemode 五页不再出现开关；tdp/hhd 页显示带计数开关；统计逻辑加单测 |
| F4 | 概览功耗数字含义不清（PL1 vs custom.tdp vs boost） | index.js:311 只显示 hw.ppt_pl1_spl | **复审修正：tdp 页第 345 行已显示 PL1/PL2/FPPT 三路回读，不缺 boost**；问题仅在主页那一个数字。修改：mode=custom 且 custom.tdp 有效时主数值显示 custom.tdp，副标签「自定义 TDP」；否则显示 PL1 并标「PL1 持续」 | 自定义 15W 场景下主界面显示 15W；预设模式显示 PL1；单测覆盖两分支 |
| F5 | MAINTENANCE 拦截文案硬编码中文 | main.py validate() | 文案并入 P2 i18n 字符串表（后端按语言返回），P0 阶段仅统一措辞 | 随 P2 验收 |

涉及文件：index.js、tests/test_frontend.js。构建验证：`node tools/build.js && node tests/test_frontend.js && node tests/test_frontend_refresh.js`。

---

## P1 主界面自定义指标卡（~1 天）

目标：把「设备概览」从写死 2 个指标改为用户可选 2~4 格。

1. 后端 main.py `hardware()` 扩充数据源（全部只读 sysfs，已确认设备存在）：
   - CPU 温度：k10temp hwmon temp1_input
   - PL2 短时功耗：asus-nb-wmi/ppt_pl2_sppt；PPT 峰值 ppt_fppt（已读）
   - 风扇转速：asus fan1_input（已读，补 fan2）
   - 电池：BAT0 capacity、status(充电/放电)、charge_control_end_threshold（已读）
   - （可选）CPU 频率：cpufreq scaling_cur_freq
2. 前端指标池（key、标签、单位、取值函数）：GPU 温度 / CPU 温度 / PL1 / PL2 / 风扇 RPM / 电池电量 / 充电状态 / 充电阈值 / TDP(custom)。
3. 默认布局 2×2：GPU 温度、CPU 温度、PL1、风扇。用户在概览卡「编辑」进入选择界面（多选上限 4），持久化到 localStorage（前端态，与 __hhdNativeState 同生命周期策略）。
4. 数值缺失（如无风扇）显示 — 并在选择界面禁用不可用项。
验收：真机切换指标组合后重启 QAM 仍保留；test_frontend.js 增加 hardware 字段映射与缺失回退断言。

---

## P2 插件 i18n（1~2 天）

范围：插件自身 chrome 全量文案（模块名、组名、按钮、状态、诊断、颜色页、配置页）+ 后端两组硬编码文案（MAINTENANCE 提示、performance_hud.py 的 6 组标题与 57 项标签）。

1. 前端：index.js 抽字符串表 `STR = {zh_CN:{...}, zh_TW:{...}, en:{...}}`（最小三语言，与 HHD 支持对齐；pt_BR/ru_RU/ko 后续可加）。
2. 语言解析优先级：插件显式设置 > HHD `hhd.settings.language`（非 system 时）> `navigator.language` > zh_CN。HHD 设为 system 时插件跟随 navigator.language —— 实现「随掌机语言自动切换」。
3. 手动调整：「后台设置」页顶部加「插件界面语言」下拉（自动/简中/繁中/English），选择写 localStorage，立即重渲染。
4. 后端：`performance_hud.py` GROUPS/OPTIONS 标签按 locale 拆表；`hud()` 调用时读 HHD 当前 language 返回对应文案。MAINTENANCE 提示同样处理。
5. 已验证的联动机制（**真机验证通过**）：POST `/api/v1/state` 嵌套树 `{'hhd':{'settings':{'language':'C'}}}` → 200；`state.version` 由 `cab1d863-zh_CN` 变为 `cab1d863-C`；title 全部重本地化（华硕 TDP→Asus TDP、电池→Battery Settings、Keyboard (Gaming Only)、Power）；恢复 zh_CN 后 title 复原。注意：PATCH 单路径与数组 body 均被后端拒绝，必须用 main.py validate() 产出的嵌套树格式。切语言后 4s 轮询自动刷新 schema 缓存。
验收：设备 HHD 语言切 English → 后端标签英文且插件 chrome 英文；插件下拉手动切繁中生效且重启 QAM 保留。

---

## P3 界面与功能精简（1~2 天，需设计对齐后动工）

1. 模块合并 11 → 8：
   - tdp + __compute → 「性能」（两页内容并入一页分节；功耗/能效/频率本就同属一个心智模型）
   - gamemode 并入 shortcuts → 「操作」（重启 Windows/休眠降级为底部「系统操作」小节）
   - __diagnostics 并入 hhd → 「维护」
   - 保留：__fans、rgb、__screen、__hud、__profiles
   - 注意：groups 分组展示不变，只减页面数；tests 用例过滤表同步更新。
   - 复审补充：合并时顺手删除 __compute/__fans/rgb/shortcuts/gamemode 五页的死高级开关（F3 的彻底解法），合并后仅「性能」（含原 tdp）与「维护」（含原 hhd）两处保留开关。
2. __hud 精简：默认展开常用 12 项（帧率、mako 帧生成、frame_timing、cpu_stats、cpu_temp、gpu_stats、gpu_temp、ram、vram、battery、power、rog_fans），其余 45 项折叠进「显示全部 (45)」；折叠态持久化。
3. 视觉层级（参照 SteamOS 原生 QAM 质感，待用户确认参照物）：
   - 概览区 2×2 指标网格（P1 交付）
   - 模块卡：图标加底色 tint、hover/focus 高亮、去描述小字或降为一行
   - 页头统一：返回 + 标题一行，副标题与开关下沉到内容区
4. rgb：仅渲染当前 mode 的参数块（其余收起为「更改模式时展开」）。
验收：11→8 后 home 分组计数正确；HUD 折叠态重启 QAM 保留；既有 75 控制回调测试全部迁移通过。

---

## P4 性能与健壮性（半天）

1. 轮询分级：`__home`/`tdp`(合并后「性能」) 保持 4s；其余页面 12s；`__screen/__hud/__profiles` 维持暂停。减少游戏中周期性 CPU 唤醒。
2. 去重优化：state 比较从全量 JSON.stringify 改为关键字段浅比较（version、tdp.mode、custom.tdp、fan.mode、error/status），schema 比较仅比 version。
3. （可选）apply 读回重试 20×0.15s 与 TDP 防抖 25×0.1s 参数暴露到常量区便于调优。
验收：真机游戏内 `pidstat`/`top` 抽样确认插件进程 CPU 占用下降；行为无回归。

---

## P5 工程与仓库卫生（穿插进行）

1. 提交当前未提交工作区（版本号已改为 **0.3.0**，取代 `0.3.0-local.4`）——先 `git add -A && git commit` 固化基线并打 tag `v0.3.0`，再开始 P0。**复审核实（git status 全量）**：已修改 NOTICE.md、README.md、dist/index.js、index.js、maintenance/repair-hhd.sh、mako_hud.py、package.json、performance_hud.py、plugin.json、tests/test_frontend.js、tests/test_mako_hud.py、tests/test_performance_hud.py、tools/verify_ui.py；未跟踪 docs/2026111{5,8}-*.md ×6、docs/20261123-optimization-plan.md、maintenance/install_input_cache.py、tests/fixtures/hhd_uinput_close_4_1_12.py.txt、tests/fixtures/steam-dialog-button.css、tests/test_frontend_refresh.js、tests/test_input_cache.py、tools/preview_ui.js、tools/probe_input_cache.py。本地 main == origin/main（0 ahead / 0 behind，HEAD 2c1b806 = tag v0.3.0-local.1），全部 local.2~.4 改动均未提交。
2. achievements/（Quick Achievements 独立插件）拆到独立仓库或移出主仓库；artifacts/ 内 ferestre-research、nexus-downgrade-research 两个 vendored 研究仓库移出（保留 zip 产物）。
3. 部署脚本化：补 `tools/deploy.sh` = ssh 推送 dist+py → 重载 Decky → 跑 tools/verify_live.py；真机验证流程文档化。
4. **版本策略（用户 2026-11-23 指定）：废弃 `local.N` 命名，改用纯 semver 最小自增。** 现状：已发布 tag 为 v0.2.0-local.2、v0.3.0-local.1（= HEAD）；artifacts/ 内 local.2/.3/.4 zip 为同一工作区的中间产物，不再作为版本号使用。规则：当前工作区固化为 **0.3.0**（tag v0.3.0）；此后每次发布 patch 位最小自增 0.3.1、0.3.2…；仅在出现破坏性改动时升 minor（0.4.0）。package.json 为唯一版本源（tools/package.py 从此读取 zip 文件名）。

---

## 明确不做（本轮范围外）

- 输入方案迁移 InputPlumber（docs/20261118-ui-and-input-scope.md 已记 defer）
- FSR 注入保持独立插件
- per-game 自动配置、AC/电池自动切换 profile（记录为未来候选）
- HHD 后端本体修改（maintenance/ 补丁仅维护现状）

## 建议执行顺序与依赖

P5.1(基线提交) → P0 → 真机部署验证 → P1 → P2 → P3（需要设计参照物确认）→ P4（可与 P3 并行）→ P5 其余项。
每阶段完成即部署 ROG 验证：构建 → 单测 → tools/deploy.sh → QAM 手检 + verify_live.py。

---

## 复审修正（2026-11-23 第二轮：对照代码工作区 + 真机逐条核查）

### 1. 高级开关真实覆盖面（推翻首轮「3 页死开关」，实为 5 页）

对 `tests/fixtures/schema.json` 全树遍历 + 真机 `/api/v1/settings` 实时比对，**HHD 后端在 tdp / rgb / shortcuts / gamemode 子树里从不打 `advanced`/`expert` 标签**（fixture 与真机一致，均为 0 个）。全 schema 仅 hhd 子树有 4 个：`settings.theme`[advanced]、`settings.enforce_limits`[expert]、`http.localhost`[advanced]、`http.token`[advanced]。

| 页面 | schema 高级节点 | 开关效果 | 门控来源 |
|---|---|---|---|
| tdp | 0 | ✅ 有效 | **index.js 硬编码**（349 行 tdp_v2 模式下拉、352-353 行 sys_tdp/cycle_tdp） |
| hhd | 4 | ✅ 有效 | schema 标签 |
| __compute | 0 | ❌ 死 | — |
| __fans | 0 | ❌ 死 | — |
| rgb | 0 | ❌ 死（371 行还把 rgb_boot/rgb_charging 的 advanced 标签剥掉了） | — |
| shortcuts | 0 | ❌ 死（整节是 non-essential，首轮误记为 advanced） | — |
| gamemode | 0 | ❌ 死 | — |

→ F3 修正为：仅 tdp/hhd 保留开关；其余 5 页删除。

### 2. 其他逐条核实

| 项 | 首轮表述 | 核实结果 |
|---|---|---|
| F2 ColorPanel 自定义 | 「静默 no-op」 | 207 行 `selected` 已能回落到 custom → **显示真实，仅缺 onChange 动作** |
| F4 功耗数字 | 「未显示 boost」 | 345 行 tdp 页**已显示 PL1/PL2/FPPT**；仅主页单数字用 PL1 而非 custom.tdp |
| P2 i18n 联动 | 「假设 title 随语言变」 | **真机验证通过**（见 P2 第 5 条） |
| 设备版本 | 未发布中间包 vs 工作区 0.3.0 | 真机 dist/index.js 已含 `hhd-mode`×2、`高级选项`×2 → **设备上已有首页概览卡与高级开关**，用户看到的就是这套 UI，分析适用 |
| 工作区状态 | 「脏树」 | main == origin/main，全部未提交改动已归并为版本 0.3.0（完整清单见 P5.1） |

### 3. 真机核实无误的 API 约束

- 写入协议：`POST /api/v1/state`，body 必须是 main.py `validate()` 产出的**嵌套树**；PATCH 单路径、数组 body 均被后端拒绝（RemoteDisconnected / 空响应）。
- 读：`GET /api/v1/state`、`GET /api/v1/settings`，socket `/run/hhd/api`。
- 本轮验证期间设备语言 zh_CN → C → zh_CN，已还原，`state.version` 复位为 `cab1d863-zh_CN`。
