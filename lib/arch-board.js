/**
 * 架构看板的「派发整理任务」纯逻辑（不发网络请求，便于单测）。
 *
 * 用户（2026-12-06 m01099）：「面板上就无法更改架构，但是里面的闸门，还有架构，
 * 可以有一个整理，也就是派发任务到对应的项目工作区当中。将其更改为对应的架构。」
 *
 * 所以锁定后的「改架构」不再是写文件，而是往**那个区**派一条 taskboard 任务：
 * 由那个区的 agent 在它自己的 VERIFY.md / agent/workflow.json / 文档目录里做整理。
 * 任务内容只是「说明与清单」，真正的写盘由被派发的会话完成——插件自己不改已锁定区。
 */
import { architectureState } from './architecture.js'

/**
 * 能不能派整理任务：只有「架构已锁定」才允许。
 * 未锁定的区应该直接在面板里做首次搭建，不需要绕一圈任务。
 * @returns {{ ok: boolean, reason?: string }}
 */
export function canDispatch (arch) {
	if (!arch || arch.locked !== true) {
		return { ok: false, reason: '这个区还没锁定架构（还没搭过骨架或没跑过会话）；请先在面板里选预设做首次搭建，不用派任务' }
	}
	return { ok: true }
}

/**
 * 组装一条 taskboard `POST /dsh-taskboard/tasks` 的请求体。
 * 字段严格照宿主 handler 的口径：title + workspaceId + urgency 必填，
 * status 只能是 backlog/todo，checklist 是字符串数组。
 *
 * @param {{
 *   workspaceId: string,
 *   workspaceTitle?: string,
 *   presetName: string,
 *   presetLabel?: string,
 *   method: string,
 *   entry?: string,
 *   description?: string,
 *   currentMethod?: string,
 * }} opts
 */
export function buildReorgTask ({
	workspaceId,
	workspaceTitle = '',
	presetName,
	presetLabel = presetName,
	method,
	entry = '',
	description = '',
	currentMethod = '',
}) {
	const where = workspaceTitle ? `「${workspaceTitle}」` : '本项目'
	const title = `整理文档架构 → ${presetLabel}`.slice(0, 200)
	const from = currentMethod ? `当前方法：${currentMethod}；` : ''
	const target = `目标方法：${method}（预设 ${presetName}）`
	const entryLine = entry ? `文档入口：\`${entry}\`（按所选知识库方法整理，已存在则保留不覆盖）` : '文档入口：沿用本区现有入口'
	const dsec = description ? `\n\n预设说明：${description}` : ''
	const prompt = [
		`请在${where}里把文档架构整理为「${presetLabel}」。`,
		'',
		`背景：本区已经跑过会话、架构已锁定，面板不再直接改文件；这次整理以派发任务的方式进行。`,
		`${from}${target}。${entryLine}。${dsec}`,
		'',
		'要做的（都在本工作区内完成，不要跨区写）：',
		'1. 读本区 agent/workflow.json 与 VERIFY.md，确认当前文档搭建方式、入口与闸门清单；',
		`2. 把 agent/workflow.json 的 docs.method 调整为 \`${method}\`，并把文档按该知识库方法整理（该合并的合并、该补索引的补索引）；`,
		'3. 按本区 VERIFY.md 声明的闸门自验，产 verdict 到 agent/verdicts/，并让 dsh-gate verify 判据未失效；',
		'4. 每次红灯/纠正按「症状 / 原因 / 修正」三段写进本区 agent/记忆回流.md。',
		'',
		'约束：判据是本区自己的（VERIFY.md + agent/gates/），跑判据的 dsh-gate CLI 与记忆体是全局共享设施，不要改全局配置；',
		'共享设施（记忆体 / Wiki 规则 / 验证 CLI / 看板）全项目一份，不做成开关。',
	].join('\n')

	return {
		title,
		workspaceId,
		urgency: 'normal',
		status: 'backlog',
		description: [
			`把${where}的文档架构整理为 ${presetLabel}（${method}）。`,
			`由面板派发：本区已锁定，整理走任务而非直接改文件。${from}${target}`,
		].join(' ').slice(0, 4000),
		prompt,
		checklist: [
			`确认目标方法 ${method} 与文档入口已写入 agent/workflow.json`,
			'文档按目标知识库方法整理完毕（索引/分类一致）',
			'VERIFY.md 声明的闸门跑通且产出合格 verdict',
			'红灯/纠正已回流到 agent/记忆回流.md',
		],
	}
}

/**
 * 首次搭建前的就绪检查：把「能不能在这里搭」讲清楚，避免把锁定区当空区覆盖。
 * @returns {{ ok: boolean, arch: object, reason?: string }}
 */
export function canApplyArchitecture (root) {
	const arch = architectureState(root)
	if (arch.locked) return { ok: false, arch, reason: arch.reason }
	return { ok: true, arch }
}
