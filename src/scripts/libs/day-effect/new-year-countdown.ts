import { themeChangeLock, updateAllToggleButtonsUI, updateTheme } from "../theme-utils";
import { addStyle, removeStyle } from "../ui-utils";
import countdownStyles from "./new-year-countdown.css?inline";

const OVERLAY_ID = "new-year-countdown";
const STYLE_ID = "new-year-countdown-style";

/** 挨拶表示を出しておく時間 */
const GREETING_MS = 15_000;
/** 花火を上げておく時間（挨拶が消えた後も少し残す） */
const FIREWORKS_MS = 45_000;
/** この残り時間になったら花火プリセットを先読みし、0時ちょうどに上げられるようにする */
const PRELOAD_MS = 90_000;
/** 確認用パラメータで指定できる最大秒数 */
const DEMO_MAX_SECONDS = 3_600;

type Phase = "idle" | "counting" | "greeting" | "confetti" | "done" | "dismissed";

interface UnitRefs {
	root: HTMLElement;
	value: HTMLElement;
}

interface OverlayRefs {
	root: HTMLElement;
	label: HTMLElement;
	unitsRoot: HTMLElement;
	units: {
		days: UnitRefs;
		hours: UnitRefs;
		minutes: UnitRefs;
		seconds: UnitRefs;
	};
	greeting: HTMLElement;
	greetingYear: HTMLElement;
}

interface BgContainer {
	destroy: () => void;
}

// ページ遷移（astro swap）で stop → start と呼ばれても状態を引き継ぐため、
// 表示状態はモジュール側に保持する。年明け後に再開して翌年までの
// カウントダウンに戻る、といった事故を防ぐための保持でもある。
let phase: Phase = "idle";
let targetMs: number | null = null;
/**
 * 祝う年の年数。targetMs の年とは別に保持する。
 * 確認用パラメータでは年明け時刻が「数秒後」にずれるため、
 * targetMs から年を取ると前年の年表記になってしまう。
 */
let celebrationYear: number | null = null;
let greetingEndsMs = 0;
let fireworksEndsMs = 0;
/** 紙吹雪を終える時刻（1月8日0時） */
let confettiEndsMs = 0;

let refs: OverlayRefs | null = null;
let tickTimer: number | null = null;
let expiryTimer: number | null = null;
let leaveTimer: number | null = null;
/** #bg-canvas を使っているのは常にこちら1つだけ（花火と紙吹雪で取り合わない） */
let bgContainer: BgContainer | null = null;
let bgKind: "fireworks" | "confetti" | null = null;
/** 花火プリセットの登録まで済ませた Promise（表示はまだしない） */
let fireworksReady: Promise<boolean> | null = null;
/** 紙吹雪プリセットの登録まで済ませた Promise（表示はまだしない） */
let confettiReady: Promise<boolean> | null = null;
/** stop / dismiss のたびに進め、非同期処理の結果が後から蘇るのを防ぐ */
let generation = 0;
let lastAriaBucket = -1;
let leaving = false;

/**
 * 動きを減らす設定かどうか
 * @returns 設定が有効であれば true
 */
function prefersReducedMotion(): boolean {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 年明け時刻と祝う年を決める
 * 大晦日は翌1月1日0時・翌年、元日は当日0時（＝既に年明けとして挨拶から
 * 始める）・当年。それ以外の日に強制表示された場合は次の年明けまで数える。
 * ?newyear-countdown=<秒> は確認用にその秒数後を年明けとして扱うが、
 * 祝う年は次の年明けの年（＝翌年）であり、数秒後の日付の年ではない。
 * @param now - 現在時刻
 * @returns 年明け時刻（ミリ秒）と祝う年
 */
function resolveTarget(now: Date): { targetMs: number; year: number } {
	const demo = Number(new URLSearchParams(location.search).get("newyear-countdown"));
	if (Number.isFinite(demo) && demo > 0) {
		return {
			targetMs: now.getTime() + Math.min(demo, DEMO_MAX_SECONDS) * 1000,
			year: now.getFullYear() + 1,
		};
	}
	if (now.getMonth() === 0 && now.getDate() === 1) {
		return { targetMs: now.getTime(), year: now.getFullYear() };
	}
	const year = now.getFullYear() + 1;
	return { targetMs: new Date(year, 0, 1, 0, 0, 0, 0).getTime(), year };
}

/**
 * 単位（日・時・分・秒）1つ分のDOMを作る
 * @param unitLabel - 単位の表示名
 * @returns ルート要素と値要素
 */
function createUnit(unitLabel: string): UnitRefs {
	const root = document.createElement("span");
	root.className = "new-year-countdown__unit";

	const value = document.createElement("span");
	value.className = "new-year-countdown__value";
	value.textContent = "--";

	const label = document.createElement("span");
	label.className = "new-year-countdown__unit-label";
	label.textContent = unitLabel;

	root.append(value, label);
	return { root, value };
}

/**
 * オーバーレイのDOMを一度だけ組み立てる
 * 以後の更新はテキストの差し替えだけを行い、innerHTML の再生成はしない
 * @returns 各要素への参照
 */
function createOverlay(): OverlayRefs {
	const root = document.createElement("div");
	root.id = OVERLAY_ID;
	root.className = "new-year-countdown";
	root.setAttribute("role", "timer");
	root.setAttribute("aria-live", "off");
	root.setAttribute("aria-label", "年越しカウントダウン");

	const label = document.createElement("span");
	label.className = "new-year-countdown__label";

	const unitsRoot = document.createElement("div");
	unitsRoot.className = "new-year-countdown__units";
	unitsRoot.setAttribute("aria-hidden", "true");
	const days = createUnit("日");
	const hours = createUnit("時間");
	const minutes = createUnit("分");
	const seconds = createUnit("秒");
	unitsRoot.append(days.root, hours.root, minutes.root, seconds.root);

	const greeting = document.createElement("div");
	greeting.className = "new-year-countdown__greeting";
	greeting.hidden = true;
	const greetingYear = document.createElement("span");
	greetingYear.className = "new-year-countdown__greeting-year";
	const greetingText = document.createElement("span");
	greetingText.className = "new-year-countdown__greeting-text";
	greetingText.textContent = "あけましておめでとうございます";
	greeting.append(greetingYear, greetingText);

	const close = document.createElement("button");
	close.type = "button";
	close.className = "new-year-countdown__close";
	close.setAttribute("aria-label", "カウントダウンを閉じる");
	close.textContent = "×";
	close.addEventListener("click", dismiss);

	root.append(label, unitsRoot, greeting, close);
	return { root, label, unitsRoot, units: { days, hours, minutes, seconds }, greeting, greetingYear };
}

/**
 * 値が変わったときだけテキストを差し替える
 * @param el - 対象要素
 * @param text - 新しい文字列
 */
function setText(el: HTMLElement, text: string): void {
	if (el.textContent !== text) {
		el.textContent = text;
	}
}

/**
 * 2桁にゼロ埋めする
 * @param n - 数値
 * @returns ゼロ埋めした文字列
 */
function pad(n: number): string {
	return String(n).padStart(2, "0");
}

/**
 * カウントダウン表示を更新する
 * @param remainingMs - 年明けまでの残りミリ秒
 */
function renderCounting(remainingMs: number): void {
	if (!refs || targetMs === null || celebrationYear === null) return;

	const totalSeconds = Math.ceil(remainingMs / 1000);
	const days = Math.floor(totalSeconds / 86_400);
	const hours = Math.floor((totalSeconds % 86_400) / 3_600);
	const minutes = Math.floor((totalSeconds % 3_600) / 60);
	const seconds = totalSeconds % 60;

	setText(refs.label, `${celebrationYear}年まで`);
	refs.units.days.root.hidden = days === 0;
	setText(refs.units.days.value, String(days));
	setText(refs.units.hours.value, pad(hours));
	setText(refs.units.minutes.value, pad(minutes));

	const secondsText = pad(seconds);
	if (refs.units.seconds.value.textContent !== secondsText) {
		refs.units.seconds.value.textContent = secondsText;
		// 最後の10秒だけ、秒が切り替わる瞬間に軽く脈打たせる
		if (totalSeconds <= 10 && !prefersReducedMotion()) {
			refs.units.seconds.root.classList.remove("is-tick");
			void refs.units.seconds.root.offsetWidth;
			refs.units.seconds.root.classList.add("is-tick");
		}
	}
	refs.root.classList.toggle("is-final-minute", remainingMs <= 60_000);

	// 読み上げは毎秒ではなく、分が変わったとき（最後は10秒ごと）だけ更新する
	const ariaBucket = totalSeconds > 60 ? Math.ceil(totalSeconds / 60) : Math.ceil(totalSeconds / 10);
	if (ariaBucket !== lastAriaBucket) {
		lastAriaBucket = ariaBucket;
		refs.root.setAttribute(
			"aria-label",
			totalSeconds > 60 ? `年越しまであと約${Math.ceil(totalSeconds / 60)}分` : `年越しまであと${totalSeconds}秒`,
		);
	}
}

/**
 * 挨拶表示に切り替える
 */
function renderGreeting(): void {
	if (!refs || targetMs === null || celebrationYear === null) return;
	refs.root.classList.remove("is-final-minute");
	refs.root.classList.add("is-greeting");
	refs.root.setAttribute("role", "status");
	refs.root.removeAttribute("aria-live");
	refs.root.removeAttribute("aria-label");
	setText(refs.label, "HAPPY NEW YEAR");
	setText(refs.greetingYear, `${celebrationYear}年`);
	refs.greeting.hidden = false;
	refs.unitsRoot.hidden = true;
}

/**
 * 花火プリセットを先読みして登録だけ済ませる（表示はまだしない）
 * 0時になってから import すると初発が遅れるため、直前に済ませておく
 */
function preloadFireworks(): void {
	if (fireworksReady || prefersReducedMotion()) return;
	fireworksReady = (async (): Promise<boolean> => {
		const { tsParticles } = await import("@tsparticles/engine");
		const { loadFireworksPreset } = await import("../tsparticles/fireworks");
		await loadFireworksPreset(tsParticles);
		return true;
	})().catch(() => false);
}

/**
 * 紙吹雪プリセットを先読みして登録だけ済ませる（表示はまだしない）
 * 花火の最中に済ませておき、花火終了と同時に切り替えられるようにする。
 * theme-gold のCSS注入もここで済むが、クラスを付けるまでは見た目は変わらない。
 */
function preloadConfetti(): void {
	if (confettiReady || prefersReducedMotion()) return;
	confettiReady = (async (): Promise<boolean> => {
		const { tsParticles } = await import("@tsparticles/engine");
		const { loadNewYearPreset } = await import("../tsparticles/new-year");
		await loadNewYearPreset(tsParticles);
		return true;
	})().catch(() => false);
}

/**
 * 背景パーティクルを破棄する
 * #bg-canvas の所有者は常に1つだけにし、花火と紙吹雪を重ねない
 */
function destroyBg(): void {
	bgContainer?.destroy();
	bgContainer = null;
	bgKind = null;
}

/**
 * 背景パーティクルを指定のプリセットで表示する
 * 既に同じものが表示中なら何もせず、別のものが表示中なら先に破棄してから
 * 読み込むため、花火と紙吹雪が同じ #bg-canvas で競合することはない。
 * @param kind - 表示する種類
 * @param gen - 開始時点の世代。途中で stop / dismiss されていたら表示しない
 */
async function showBg(kind: "fireworks" | "confetti", gen: number): Promise<void> {
	if (bgKind === kind && bgContainer) return;
	if (kind === "fireworks") preloadFireworks();
	else preloadConfetti();
	const readyPromise = kind === "fireworks" ? fireworksReady : confettiReady;
	if (!readyPromise) return;
	const ready = await readyPromise;
	const expectedPhase = kind === "fireworks" ? "greeting" : "confetti";
	if (!ready || gen !== generation || phase !== expectedPhase) return;
	if (!document.getElementById("bg-canvas")) return;
	if (bgKind === kind && bgContainer) return;

	if (kind === "confetti") {
		// ページ遷移で head が差し替わると theme-gold の style が消えるため、
		// 表示のたびに注入し直す（クラスを付けるまでは見た目は変わらない）
		const { tsParticles } = await import("@tsparticles/engine");
		const { loadNewYearPreset } = await import("../tsparticles/new-year");
		await loadNewYearPreset(tsParticles, false);
		if (gen !== generation || phase !== expectedPhase) return;
		if (bgKind === kind && bgContainer) return;
	}

	// 切り替えは必ず破棄してから。重ねて load しない
	destroyBg();
	const { tsParticles } = await import("@tsparticles/engine");
	const container = (await tsParticles.load({
		id: "bg-canvas",
		options: { preset: kind === "fireworks" ? "fireworks" : "new-year" },
	})) as BgContainer | undefined;

	if (!container) return;
	if (gen !== generation || phase !== expectedPhase) {
		container.destroy();
		return;
	}
	bgContainer = container;
	bgKind = kind;
	scheduleExpiry();
}

/**
 * タイマーを全て止める
 */
function clearTimers(): void {
	if (tickTimer !== null) window.clearTimeout(tickTimer);
	if (expiryTimer !== null) window.clearTimeout(expiryTimer);
	if (leaveTimer !== null) window.clearTimeout(leaveTimer);
	tickTimer = null;
	expiryTimer = null;
	leaveTimer = null;
}

/**
 * 表示物を取り除く（状態は保持する。ページ遷移後の再開用）
 */
function detach(): void {
	clearTimers();
	document.removeEventListener("visibilitychange", onVisibilityChange);
	refs?.root.remove();
	refs = null;
	leaving = false;
	removeStyle(STYLE_ID);
	destroyBg();
}

/**
 * 花火が終わった後の新年表示へ移る
 * 自動リロードは無いため、0時を跨いだページでもここで紙吹雪＋theme-gold
 * へ切り替える。花火を破棄してから紙吹雪を読み込むので競合しない。
 * 大晦日用に固定していた dark もここで解除し、通常のテーマ設定へ戻す。
 */
function enterConfetti(): void {
	if (phase !== "greeting" && phase !== "confetti") return;
	phase = "confetti";
	destroyBg();
	themeChangeLock(false);
	updateTheme();
	updateAllToggleButtonsUI();
	document.body.classList.add("theme-gold");
	if (prefersReducedMotion()) {
		// 動きを減らす設定では紙吹雪も出さず、テーマ色だけ新年にする。
		// theme-gold のCSSはプリセット側にあるため、注入だけ行う
		void (async (): Promise<void> => {
			const { tsParticles } = await import("@tsparticles/engine");
			const { loadNewYearPreset } = await import("../tsparticles/new-year");
			await loadNewYearPreset(tsParticles, false);
		})().catch(() => undefined);
		scheduleExpiry();
		return;
	}
	void showBg("confetti", generation);
	scheduleExpiry();
}

/**
 * 紙吹雪期間が終わったときの片付け
 */
function finishConfetti(): void {
	phase = "done";
	document.body.classList.remove("theme-gold");
	detach();
}

/**
 * 挨拶・花火・紙吹雪の期限が来たら片付ける／切り替える予約を入れる
 */
function scheduleExpiry(): void {
	if (expiryTimer !== null) window.clearTimeout(expiryTimer);
	const candidates: number[] = [];
	if (phase === "greeting" && refs && !leaving) candidates.push(greetingEndsMs);
	if (phase === "greeting") candidates.push(fireworksEndsMs);
	if (phase === "confetti") candidates.push(confettiEndsMs);
	if (candidates.length === 0) return;

	expiryTimer = window.setTimeout(
		() => {
			const now = Date.now();
			if (phase === "confetti") {
				if (now >= confettiEndsMs) finishConfetti();
				else scheduleExpiry();
				return;
			}
			if (phase !== "greeting") return;
			if (refs && now >= greetingEndsMs && !leaving) {
				// 挨拶だけフェードアウトさせ、花火は期限まで残す
				const leavingRefs = refs;
				leaving = true;
				leavingRefs.root.classList.add("is-leaving");
				leaveTimer = window.setTimeout(
					() => {
						leavingRefs.root.remove();
						if (refs === leavingRefs) {
							refs = null;
							removeStyle(STYLE_ID);
						}
					},
					prefersReducedMotion() ? 0 : 600,
				);
			}
			if (now >= fireworksEndsMs) {
				// 花火終了＝新年表示への切り替え。ここで所有権を移す
				enterConfetti();
				return;
			}
			scheduleExpiry();
		},
		Math.max(0, Math.min(...candidates) - Date.now()),
	);
}

/**
 * 年明けの瞬間の処理
 */
function celebrate(): void {
	if (phase !== "counting" || targetMs === null || celebrationYear === null) return;
	const now = Date.now();
	confettiEndsMs = new Date(celebrationYear, 0, 8, 0, 0, 0, 0).getTime();
	// タブが裏にあって花火の時間を過ぎていたら、挨拶・花火は飛ばして
	// そのまま新年表示（紙吹雪）へ移る。紙吹雪期間も過ぎていれば終える
	if (now - targetMs > FIREWORKS_MS) {
		if (now >= confettiEndsMs) {
			phase = "done";
			detach();
			return;
		}
		phase = "greeting";
		greetingEndsMs = now;
		fireworksEndsMs = now;
		refs?.root.remove();
		refs = null;
		removeStyle(STYLE_ID);
		enterConfetti();
		return;
	}
	phase = "greeting";
	greetingEndsMs = Math.max(now, targetMs) + GREETING_MS;
	fireworksEndsMs = Math.max(now, targetMs) + FIREWORKS_MS;
	if (tickTimer !== null) window.clearTimeout(tickTimer);
	tickTimer = null;
	renderGreeting();
	// 花火の間に紙吹雪も先読みし、終了と同時に切り替えられるようにする
	preloadConfetti();
	void showBg("fireworks", generation);
	scheduleExpiry();
}

/**
 * 残り時間を描画し、次に表示が変わる瞬間に合わせて起きる
 * setInterval のドリフトを避け、常に実時刻から計算し直す
 */
function tick(): void {
	if (phase !== "counting" || targetMs === null) return;
	const remaining = targetMs - Date.now();
	if (remaining <= 0) {
		celebrate();
		return;
	}
	renderCounting(remaining);
	if (remaining <= PRELOAD_MS) preloadFireworks();
	// 表示秒数が切り替わる瞬間（残りが整数秒になる点）に合わせる
	tickTimer = window.setTimeout(tick, ((remaining - 1) % 1000) + 1);
}

/**
 * タブが表に戻ったとき、裏で止まっていたタイマーの遅れを取り戻す
 */
function onVisibilityChange(): void {
	if (document.visibilityState !== "visible") return;
	if (phase === "counting") {
		if (tickTimer !== null) window.clearTimeout(tickTimer);
		tick();
	} else if (phase === "greeting" || phase === "confetti") {
		scheduleExpiry();
	}
}

/**
 * ユーザーが閉じたとき。以後のページ遷移でも再表示しない
 */
function dismiss(): void {
	phase = "dismissed";
	generation++;
	document.body.classList.remove("theme-gold");
	detach();
}

/**
 * 大晦日の年越しカウントダウンを開始する
 * 0時を跨いだら挨拶表示＋花火に切り替わり、花火が終わったら自動
 * リロードなしで紙吹雪＋theme-gold の新年表示へ移る。
 * ページ遷移で stop → start と呼ばれた場合は状態を引き継いで再開する。
 */
export function startNewYearCountdown(): void {
	if (phase === "done" || phase === "dismissed") return;

	if (targetMs === null || celebrationYear === null) {
		const resolved = resolveTarget(new Date());
		targetMs = resolved.targetMs;
		celebrationYear = resolved.year;
		phase = "counting";
	}

	// 紙吹雪フェーズでの再開（ページ遷移後）はオーバーレイを作らず、
	// テーマと紙吹雪だけを新しいページへ付け直す
	if (phase === "confetti") {
		if (Date.now() >= confettiEndsMs) {
			finishConfetti();
			return;
		}
		document.body.classList.add("theme-gold");
		document.addEventListener("visibilitychange", onVisibilityChange);
		if (!prefersReducedMotion()) void showBg("confetti", generation);
		scheduleExpiry();
		return;
	}

	if (refs && document.body.contains(refs.root)) return;

	leaving = false;
	addStyle(countdownStyles, STYLE_ID);
	refs = createOverlay();
	document.body.appendChild(refs.root);
	document.addEventListener("visibilitychange", onVisibilityChange);
	lastAriaBucket = -1;

	if (phase === "greeting") {
		if (Date.now() >= fireworksEndsMs) {
			// 遷移中に花火の期限を過ぎていたら、そのまま新年表示へ
			refs.root.remove();
			refs = null;
			removeStyle(STYLE_ID);
			enterConfetti();
			return;
		}
		renderGreeting();
		void showBg("fireworks", generation);
		preloadConfetti();
		scheduleExpiry();
		return;
	}

	// 元日に開いた場合は tick が即座に挨拶へ切り替える
	tick();
}

/**
 * 年越しカウントダウンを停止する
 * 表示物と背景パーティクルは破棄するが、状態は保持して再開できるようにする
 */
export function stopNewYearCountdown(): void {
	generation++;
	detach();
}
