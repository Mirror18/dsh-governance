/**
 * 项目整体架构看板的数据层。
 *
 * 三条事实决定这一层的形状（2026-12-06 实测，见 agent/LEDGER.md D-37）：
 *  1. 插件是进程级的：`~/.dsh/profiles/web/{package.json,cordis.patch.yml}` 一份，
 *     宿主 loader 没有按工作区启停的钩子。所以「每个工作区启用不同插件」做不到，
 *     面板只能显示「全局启用了哪些、被调成了什么样、配置写在哪」。
 *  2. 工作区可以在面板里建：宿主有 `workspaceRegistry.create(path, title)`。
 *  3. 「有没有跑过第一次会话」是可判的：宿主按 projectKey(cwd) 把会话落进
 *     `~/.dsh/sessions/--<slug>--/<sessionId>/`，目录不存在就是还没跑过。
 *
 * 于是「首次搭建」只在第 3 条为假时可写；一旦有会话，架构锁定，改动只能靠
 * 往那个区派发一条 taskboard 任务（= 用户说的「整理」）。
 */
import { closeSync, existsSync, lstatSync, openSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { mkdirInsideRoot } from './core/safety.js';
import { deriveLifecycle } from './lifecycle.js';
import { hasRecentPassingVerdict, VERDICT_MAX_AGE_MS } from './verdicts.js';

function dshHome() {
	return process.env.DSH_HOME || join(homedir(), '.dsh');
}

export function sessionsRoot() {
	return join(dshHome(), 'sessions');
}

/**
 * 复刻宿主的 projectKey（`@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js`
 * 的 `projectKey(cwd)`）：分隔符连续折叠成一个 `-`，安全字符保留，其它转 `~XXXX`，
 * 两端各加 `--`，中段截断到 251。
 *
 * 这是本插件唯一一处「抄宿主内部实现」的地方，理由是宿主没有导出它，而判定
 * 「有没有跑过会话」必须和宿主用同一把尺子。抄错的表现是「已跑过的区被当成
 * 未跑过」，所以 architecture.test.js 用几个真实路径把规则钉住。
 */
export function projectKey(cwd) {
	if (!cwd) throw new Error('cannot encode an empty project path');
	let readable = '';
	let separatorRun = false;
	for (let i = 0; i < cwd.length; i++) {
		const code = cwd.charCodeAt(i);
		const ch = String.fromCharCode(code);
		if (ch === '/' || ch === '\\' || ch === ':') {
			if (!separatorRun) readable += '-';
			separatorRun = true;
		} else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
			readable += ch;
			separatorRun = false;
		} else {
			readable += '~' + code.toString(16).toUpperCase().padStart(4, '0');
			separatorRun = false;
		}
	}
	return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`;
}

/** 会话目录里有多少个会话（每个会话一个子目录）。读不到返回 0。 */
export function countSessions(root) {
	if (typeof root !== 'string' || !isAbsolute(root)) return 0;
	try {
		const dir = join(sessionsRoot(), projectKey(root));
		if (!statSync(dir).isDirectory()) return 0;
		return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
	} catch {
		return 0;
	}
}

/**
 * 这个区还能不能改架构。唯一判据是「有没有会话」，因为用户定的是
 * 「进行第一次会话之后，面板上就无法更改架构」。
 */
export function architectureState(root) {
	// 单一真源（2026-12-13 m00545）：锁定/stage 一律从可观测事实派生，
	// 不再在这里另判一套布尔位。会话数与骨架读盘仍复用本模块的原语，
	// 通过 opts 注入，保证与 countSessions/skeletonState 完全同尺子。
	const sessions = countSessions(root);
	const skeleton = skeletonState(root);
	const life = deriveLifecycle(root, {
		sessions,
		hasScheme: skeleton.hasScheme,
		hasVerify: skeleton.hasVerify,
		// 2026-12-14：S3 生产可达——注入本区近期是否有合格 verdict，
		// 否则 deriveLifecycle 的 recentVerdict 恒 false，面板永远停在 S2。
		recentVerdict: hasRecentPassingVerdict(root, Date.now(), VERDICT_MAX_AGE_MS),
	});
	return {
		root,
		sessions: life.facts.sessions,
		skeleton,
		stage: life.stage,
		label: life.label,
		locked: life.locked,
		reason: life.reason,
	};
}

/** 骨架搭好没有：看 agent/workflow.json 与 VERIFY.md 在不在。 */
export function skeletonState(root) {
	if (typeof root !== 'string' || !isAbsolute(root)) {
		return { hasScheme: false, hasVerify: false, ready: false };
	}
	const hasScheme = existsSync(join(root, 'agent', 'workflow.json'));
	const hasVerify = existsSync(join(root, 'VERIFY.md'));
	return { hasScheme, hasVerify, ready: hasScheme && hasVerify };
}

/** 把任意路径收成本区内的相对路径；越界返回 null。 */
export function relativeInRoot(root, p) {
	if (typeof root !== 'string' || typeof p !== 'string') return null;
	const abs = isAbsolute(p) ? p : resolve(root, p);
	if (!resolve(abs).startsWith(resolve(root) + sep) && resolve(abs) !== resolve(root)) return null;
	return resolve(abs).slice(resolve(root).length).replace(/^\/+/, '');
}

/**
 * 「把新建工作区放到面板里做」的路径围栏（D-37）。宿主 create() 自己会 realpath +
 * 要求目录已存在，但**插件先挡一道**更稳：只允许绝对、已存在、真实目录、且落在用户
 * 家目录之内（不许把 `/`、`/etc`、`~/.ssh` 之类注册成工作区）。已注册在别处（WSL 挂载）
 * 的区不受影响——这里只管「新建」。
 * @returns {{ ok: boolean, root?: string, title?: string, message?: string }}
 */
export function validateNewWorkspacePath(path, title, baseHome = process.env.DSH_TEST_HOME || homedir()) {
	if (typeof path !== 'string' || path === '' || !isAbsolute(path)) {
		return { ok: false, message: '工作区路径必须是绝对路径' };
	}
	// 字面拒绝 `..`：家目录判定用 realpath，但先把明显的越界写法挡掉更可读。
	if (path.split(/[\\/]/).includes('..')) {
		return { ok: false, message: '工作区路径不允许包含 ..' };
	}
	let real;
	try {
		real = realpathSync(path);
	} catch {
		return { ok: false, message: '目录不存在或无法解析：' + path };
	}
	try {
		if (!lstatSync(real).isDirectory()) return { ok: false, message: '不是目录：' + path };
	} catch {
		return { ok: false, message: '不是目录：' + path };
	}
	let home;
	try {
		home = realpathSync(baseHome);
	} catch {
		return { ok: false, message: '家目录无法解析：' + baseHome };
	}
	if (real === home || !real.startsWith(home + sep)) {
		return { ok: false, message: '新建工作区只允许落在用户家目录之内的真实目录（已注册的其它区不受影响）' };
	}
	const cleanTitle = typeof title === 'string' && title.trim() !== '' ? title.trim().slice(0, 120) : basename(real);
	return { ok: true, root: real, title: cleanTitle };
}

/**
 * 首次搭建时把预设的 `entry` 落成一个最小可编辑的文档桩。
 * 只在文件**不存在**时写；存在就原样保留（不覆盖人已经写好的 README/docs）。
 * 路径必须是本区内的相对路径；父目录也只允许在本区内创建。
 * 写盘用同目录 tmp + rename（与 scheme.mjs 的 H1 修复同口径），不跟随软链接。
 */
export function scaffoldEntry(root, entry, methodLabel) {
	if (typeof entry !== 'string' || entry === '' || isAbsolute(entry)) {
		return { created: false, reason: 'entry 不是区内相对路径，跳过' };
	}
	const rel = relativeInRoot(root, entry);
	if (!rel || rel.split(/[\\/]/).includes('..')) {
		return { created: false, reason: 'entry 越出本区，跳过' };
	}
	const target = resolve(root, rel);
	try {
		// lstat 成功就说明这个路径上**已经有东西**（普通文件 / 目录 / 软链接 / FIFO …
		// 都算）。一律保留、不覆盖、不跟随——与 scheme.mjs 的 H1 修复同口径：
		// 只判 isFile/isDirectory 会漏掉软链接，rename 就会把软链本身替掉。
		lstatSync(target);
		return { created: false, reason: '入口已存在，保留：' + rel };
	} catch (error) {
		if (error && error.code !== 'ENOENT') return { created: false, reason: '无法检查入口：' + error.message };
	}
	const parent = join(target, '..');
	const parentRel = relativeInRoot(root, parent);
	if (parentRel === null) return { created: false, reason: '入口父目录越出本区，跳过' };
	const made = mkdirInsideRoot(root, parent);
	if (!made.ok) return { created: false, reason: made.message };
	const realTarget = join(made.realDir, basename(target));
	try {
		const tmp = `${realTarget}.tmp-${process.pid}`;
		const body = `# ${basename(target)}\n\n` +
			`> 由「治理环」首次搭建生成。文档搭建方式：${methodLabel || '未指定'}。\n` +
			`> 这里是入口文件，按所选知识库方法继续补内容；「什么算通过」写在 VERIFY.md。\n`;
		let fd;
		try {
			fd = openSync(tmp, 'wx', 0o644);
			writeSync(fd, body);
			closeSync(fd);
			fd = undefined;
			renameSync(tmp, realTarget);
		} catch (error) {
			if (fd !== undefined) { try { closeSync(fd) } catch {} }
			try { unlinkSync(tmp) } catch {}
			return { created: false, reason: '写入入口失败：' + error.message };
		}
		return { created: true, path: rel };
	} catch (error) {
		return { created: false, reason: String(error?.message ?? error) };
	}
}
