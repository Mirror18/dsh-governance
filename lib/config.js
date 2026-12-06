/**
 * 0.11.0：本文件退役（保留为说明，不再被任何代码 import）。
 *
 * 旧版这里放的是 `state.json`（`{ askEnabled: boolean }`）——插件自己的「人审开关」
 * 与面板 toggle。2026-12-06 调研确认：DSH 宿主原生就有 `approval/policy`
 * （ask / never）+ `tools/pre-execute` 的 ask 承载机制，插件再开第二套开关是重复，
 * 而且会出现「面板显示关、宿主仍弹窗」或反之的判断分叉。所以：
 *
 *   - 人审开关只归宿主：`approval/policy=never` 时宿主把 ask 降级成 deny；
 *   - 插件恒定做判定（高危命令 / 写全局配置 / 验证闭环），不再读写 state.json；
 *   - 面板不再有 toggle，route.js 不再有 `set` action。
 *
 * 真正需要持久化的全局配置现在在 `lib/global-arch.js` 的
 * `~/.dsh/dsh-governance/architecture/config.json`（全局架构层：插件联动 /
 * 缝合说明 / 验收条件 / 目录指纹规则），写盘围栏与 scheme.mjs 的 H1 同款。
 * 验收见 `test/config.test.js`（已改为测全局架构层）。
 */
