/**
 * 「工作流相关的三方插件」在哪、被调成了什么样、配置由谁决定。
 *
 * 结论先写在这里，因为它是这一层存在的理由：**插件是进程级的**。宿主 loader
 * 在 `~/.dsh/profiles/<profile>/` 里读一次 `package.json` 与 `cordis.patch.yml`，
 * 没有「按工作区启停」的钩子（D-31、D-37 两次独立查证同一结论）。所以这一层
 * 只做两件事：把「全局到底装了什么」如实列出来，把「它被改成了什么样」指出来
 * ——包括 patch 停用、link: 本地源码、站点补丁。**不要**给这里加勾选框。
 *
 * 数据来源（都是只读）：
 *  - `package.json` 的 `dependencies`：装了什么、版本、是否 `link:` 本地源码。
 *  - `cordis.patch.yml` 的 `- id: … disabled: true`：哪些行被停用了，
 *    紧邻的 `#` 注释往往写着为什么（一并摘出来给面板看）。
 *  - `pnpm-workspace.yaml` 的 `patchedDependencies`：打了站点补丁的包。
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** 当前 profile 目录。插件跑在宿主里，用的就是启动它的那个 profile。 */
export function profileDir() {
	return process.env.DSH_PROFILE_DIR || process.env.DSH_PROFILE_ROOT || join(dshHome(), 'profiles', 'web');
}

function dshHome() {
	return process.env.DSH_HOME || join(homedir(), '.dsh');
}

function readText(file) {
	try {
		return readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

function readJson(file) {
	const text = readText(file);
	if (text === null) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/**
 * 哪些插件算「工作流相关」。判据不是名字像不像，而是**它参不参与
 * 「约束 / 验证 / 记忆 / 派发 / 检索」这五件事中的任何一件**。
 * 每个条目写清它在工作流里的角色，面板据此分组显示。
 */
const WORKFLOW_PLUGINS = [
	{ match: /^dsh-mnemon$/, role: '记忆体', note: '记忆的容器与检索；全项目共享' },
	{ match: /^dsh-taskboard$/, role: '派发', note: '任务的看板与执行；「整理架构」靠它派发' },
	{ match: /^dsh-governance$/, role: '约束', note: '本插件：方案声明 + 交付前问验证' },
	{ match: /^dsh-bws$/, role: '凭证', note: '凭证金库；密钥不进仓库与对话' },
	{ match: /^dsh-planning-with-files$/, role: '计划', note: '把计划落到磁盘并跨会话续接' },
	{ match: /^dsh-plugin-guard$/, role: '健壮性', note: '插件健康隔离，防止一个坏插件拖垮宿主' },
	{ match: /^dsh-plugin-rea$/, role: '检索', note: '资料检索（当前被 patch 停用）' },
	{ match: /^dsh-context$/, role: '检索', note: '上下文占用的可见化' },
	{ match: /^billion-context$/, role: '检索', note: '长会话压缩与召回' },
	{ match: /^@deepseek-ai\/dsh-subagent-codex$/, role: '派发', note: '子代理（Codex 线）' },
	{ match: /^@deepseek-ai\/dsh-subagent-claude-code$/, role: '派发', note: '子代理（Claude Code 线）' },
];

/** 装了什么 + 版本 + 是不是本地源码。 */
export function readDependencies(dir = profileDir()) {
	const pkg = readJson(join(dir, 'package.json'));
	const deps = pkg?.dependencies ?? {};
	return Object.entries(deps).map(([name, spec]) => ({
		name,
		spec: String(spec),
		link: String(spec).startsWith('link:'),
		git: String(spec).startsWith('github:') || String(spec).startsWith('git+'),
		version: String(spec).replace(/^link:/, ''),
	}));
}

/**
 * 从 cordis.patch.yml 里挑出被停用的行，并把紧邻上方的 `#` 注释当作理由。
 * 刻意不做 YAML 解析：这里只认 `- id:` / `disabled: true` 两行结构，
 * 解析错的表现是「少列一条」，不会造成误判（列不出来比列错更可接受）。
 */
export function readDisabled(dir = profileDir()) {
	const text = readText(join(dir, 'cordis.patch.yml'));
	if (text === null) return [];
	const lines = text.split('\n');
	const rows = [];
	for (let i = 0; i < lines.length; i++) {
		const idMatch = /^- id:\s*(\S+)/.exec(lines[i]);
		if (!idMatch) continue;
		const id = idMatch[1];
		// 往下最多看 6 行，找 disabled: true 与 name
		let disabled = false;
		let name = null;
		for (let j = i + 1; j < Math.min(i + 7, lines.length); j++) {
			if (/^- id:/.test(lines[j])) break;
			const dis = /^\s+disabled:\s*true\s*$/.exec(lines[j]);
			if (dis) disabled = true;
			const nm = /^\s+name:\s*['"]?([^'"\n]+)['"]?\s*$/.exec(lines[j]);
			if (nm) name = nm[1];
		}
		if (!disabled) continue;
		// 往上找紧邻的注释块
		const why = [];
		for (let j = i - 1; j >= 0 && j > i - 8; j--) {
			const c = /^#\s?(.*)$/.exec(lines[j]);
			if (!c) break;
			why.unshift(c[1]);
		}
		rows.push({ id, name, why: why.join(' ').trim() });
	}
	return rows;
}

/** 打了站点补丁的包（`pnpm-workspace.yaml` 的 patchedDependencies）。 */
export function readPatched(dir = profileDir()) {
	const text = readText(join(dir, 'pnpm-workspace.yaml'));
	if (text === null) return [];
	const rows = [];
	for (const line of text.split('\n')) {
		const m = /^\s{2}([^:\s]+):\s*(\S+)\s*$/.exec(line);
		if (m && m[1].includes('@') && m[2].startsWith('patches/')) rows.push({ pkg: m[1], file: m[2] });
	}
	return rows;
}

/**
 * 面板要的那一份。`config` 说明「配置由谁决定」，因为用户特别问了
 * 「里面又是怎么确定配置的」——答案是：**这个文件是人写的，agent 只能读**。
 */
export function pluginBoard() {
	const dir = profileDir();
	const deps = readDependencies(dir);
	const disabled = readDisabled(dir);
	const patched = readPatched(dir);

	const disabledNames = new Set(disabled.map((d) => d.name).filter(Boolean));
	const patchedNames = new Set(patched.map((p) => p.pkg.replace(/@[^@]*$/, '')));

	const rows = deps.map((d) => {
		const wf = WORKFLOW_PLUGINS.find((w) => w.match.test(d.name));
		const isDisabled = disabledNames.has(d.name) || disabled.some((x) => x.id === d.name);
		const isPatched = patchedNames.has(d.name);
		return {
			name: d.name,
			version: d.version,
			link: d.link,
			workflow: Boolean(wf),
			role: wf?.role ?? null,
			note: wf?.note ?? null,
			disabled: isDisabled,
			patched: isPatched,
			// 「被调成了什么样」：一句话说清
			adjust: d.link ? '本地源码（link:）' : isDisabled ? '被 patch 停用' : isPatched ? '打了站点补丁' : '原样',
		};
	});

	return {
		profile: dir,
		present: existsSync(join(dir, 'package.json')),
		// 用户问的「能否按工作区启用不同插件」——这里直接给答案，面板照抄显示
		perWorkspace: false,
		perWorkspaceWhy:
			'插件由宿主在全进程加载一次：配置在 ' +
			join(dir, 'package.json') +
			' 与 cordis.patch.yml，没有「按工作区启停」的钩子。' +
			'所以每个工作区看到的是同一套插件；能按区不同的只有文档方法与闸门（写在各区的 agent/workflow.json 与 VERIFY.md）。',
		config: [
			{ file: join(dir, 'package.json'), role: '装了什么、版本、是否 link: 本地源码', by: '人（agent 只读）' },
			{ file: join(dir, 'cordis.patch.yml'), role: '每行的启用/停用与配置覆盖（含 patch 停用理由）', by: '人（agent 只读）' },
			{ file: join(dir, 'pnpm-workspace.yaml'), role: '站点补丁登记（patchedDependencies）', by: '人（agent 只读）' },
		],
		workflowPlugins: rows.filter((r) => r.workflow),
		others: rows.filter((r) => !r.workflow),
		disabled,
		patched,
		total: rows.length,
	};
}
