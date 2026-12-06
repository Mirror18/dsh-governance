# 2026-12-06 · 按 PKMer 大纲定「文档搭建规范」，并把预设/闸门改为全局默认

## 背景

用户 m00528 三条：

1. **面板不能下滑** —— 已在 `~/src/dsh-governance/client.js` 修好（`.govx-page` 自己 `overflow-y:auto`，
   宿主 `centerCol` 是 `overflow:hidden` 且不给滚动条）。浏览器实测：视口 380px 时 `scrollTop` 0→93。
2. **「文档形式是要有已经搭建好的。这个文件下，就是所需要的文档使用的知识库大纲。不过需要自己总结一遍。」**
   —— 附件 `PKMer 知识库搭建体系.md` 是**方法层大纲**，不能照抄，要按本仓实情总结成一套可执行的搭建规范。
3. **「预设闸门等，其实是可以搞成全局默认的。因为他的架构上，本身是作为默认结构的。本身就是去约束整体的大模型，别出错。」**
   —— 预设与闸门属于**默认结构**，不再是每区自己勾出来的东西。

对照 0.9.0 现状：

- 文档方法枚举 `diataxis/kcs/story-bible/code-as-truth/sop/freeform` 只有**名字**，没有说清每套方法
  「按什么尺子搭、按什么查、失效条件是什么」。PKMer 给了三把尺子（管理单元 / 检索符号 / 组织成本 vs 检索成本），
  正好补这个空缺。
- `default.json` 只有 `docs.method: freeform`，`presets/` 是两个模板文件；闸门（`VERIFY.md` + `agent/gates/`）
  每个区各写一份，但**闸门清单本身**没有全局默认——新区必须自己从零想「该设哪些闸」。

## 目标

四条硬结论落成代码与文档：

1. **文档搭建规范成文**：新增 `docs/解释/文档搭建规范-按知识库方法选型-2026-12-06.md`，
   按 PKMer 的三把尺子（管理单元 / 检索符号 / 组织成本与检索成本之比）把六种方法逐个量一遍，
   给出本仓的选型理由与**失效条件**（规模涨到多少该换方法），并写清「记录方式 ≠ 组织方式」这条纪律。
2. **方法不再只是枚举名**：`lib/scheme.mjs` 的 `DOC_METHODS` 每项补三个字段
   `unit`（管理单元：笔记 / 问题 / 场景 / 代码 / 步骤 / 自由）、`index`（靠什么检索）、
   `breaks`（哪种规模会失效）——面板与文档共用同一份事实，不各写一套。
3. **闸门清单全局默认化**：全局 `default.json` 增加 `gates` 段，声明**默认闸门清单**
   （每个区都有、且与仓库内容无关的通用闸：`docs-index-sync` 这类除外，只放真正通用的）。
   项目 `agent/workflow.json` 的 `docs` 段可增删，但**默认结构来自全局**，新区 init 即继承。
4. **预设降级为「套用」而不是「来源」**：`presets/` 保留但语义收窄为「一键改写 docs 段 + 闸门清单的模板」，
   文档写明「预设是搬运工具，不是架构层」。

## 目标文件

- `~/src/dsh-governance/lib/scheme.mjs` —— `DOC_METHODS` 补 `unit/index/breaks`；`DEFAULT_GATES` 与
  `resolveScheme` 返回 `gates`；`writeProjectScheme` 允许写 `docs.gates`。
- `~/src/dsh-governance/index.js` —— `schemeInfo` 透传 `methods` 三字段与 `gates`。
- `~/src/dsh-governance/client.js` —— 方法卡显示 `unit/index/breaks`；新增「默认闸门（继承自全局）」只读列表。
- `~/src/dsh-governance/test/scheme.test.js` —— 补三字段与默认闸门继承的断言。
- `~/.dsh/dsh-governance/schemes/default.json` —— 加 `gates` 段。
- `~/.dsh/dsh-governance/schemes/presets/*.json` —— 注释改为「模板」语义。
- `/home/mirror/work-flow/docs/解释/文档搭建规范-按知识库方法选型-2026-12-06.md` —— 新建（主交付物）。
- `/home/mirror/work-flow/docs/README.md` —— 加「§6 本仓用哪套方法，为什么」一小节，指向新文档。
- `/home/mirror/work-flow/docs/解释/README.md`、根 `README.md` —— 索引（docs-index-sync 强制）。
- `/home/mirror/work-flow/agent/LEDGER.md` —— D-35。

## 验证

```bash
cd /home/mirror/src/dsh-governance && npm test
```
判据：exit 0，且断言里出现 `unit` / `breaks` / 默认闸门继承三条。

```bash
cd /home/mirror/work-flow && node agent/gates/docs-index-sync.mjs
```
判据：exit 0，输出 `PASS`，检查篇数 ≥ 33（新增一篇）。

```bash
cd /home/mirror/work-flow && node agent/gates/plugin-manifest.mjs
```
判据：exit 0，输出 `PASS`。

```bash
cd /home/mirror/work-flow && node agent/gates/verdict-reflow.mjs
```
判据：exit 0，输出 `PASS`。

```bash
cd /home/mirror/work-flow && dsh-gate plan agent/plans/2026-12-06-kb-method-and-global-defaults.md
```
判据：exit 0，输出 `PASS 计划可验证`。
