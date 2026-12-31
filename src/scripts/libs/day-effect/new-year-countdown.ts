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
/** HAPPY NEW YEAR のモールス符号（単語→文字→符号） */
const MORSE_WORDS: string[][] = [
	["....", ".-", ".--.", ".--.", "-.--"],
	["-.", ".", ".--"],
	["-.--", ".", ".-", ".-."],
];
/** モールス1単位の時間。全体で約12.9秒になり、挨拶表示15秒に収まる */
const MORSE_UNIT_MS = 100;

type Phase = "idle" | "counting" | "greeting" | "confetti" | "done" | "dismissed";

interface DigitRefs {
	root: HTMLElement;
	track: HTMLElement;
	current: string | null;
	timer: number | null;
}

interface UnitRefs {
	root: HTMLElement;
	value: HTMLElement;
	digits: DigitRefs[];
	text: string;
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
	greetingYearDigits: DigitRefs[];
	vibrateButton: HTMLButtonElement;
	progressFill: HTMLElement;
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
/** 年の入れ替えアニメーションを再生済みか（ページ遷移で再生し直さない） */
let yearAnimated = false;
/** モールス振動を鳴らしたか（再開時に鳴らし直さない） */
let morsePlayed = false;
/**
 * 振動の有効化状態。ブラウザは一度もタップされていないページからの
 * navigator.vibrate をブロックするため、年越し前にボタンで有効化してもらう。
 * null は未操作（年越し時に試行だけする）、true は有効化済み、false は明示的にOFF。
 */
let vibrationArmed: boolean | null = null;
/** 最後の10秒の発光を秒境界へ合わせ直す必要があるか */
let pulseSyncPending = true;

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
 * 数字1桁分のリールDOMを作る
 * @returns リール要素への参照
 */
function createDigit(): DigitRefs {
	const root = document.createElement("span");
	root.className = "new-year-countdown__digit";
	const track = document.createElement("span");
	track.className = "new-year-countdown__digit-track";
	root.appendChild(track);
	return { root, track, current: null, timer: null };
}

/**
 * リールに1文字だけを静止表示する
 * @param digit - 対象リール
 * @param ch - 表示する文字
 */
function setDigitStatic(digit: DigitRefs, ch: string): void {
	if (digit.timer !== null) window.clearTimeout(digit.timer);
	digit.timer = null;
	digit.track.classList.remove("is-rolling");
	digit.track.style.transitionDelay = "";
	digit.track.style.transform = "";
	const char = document.createElement("span");
	char.className = "new-year-countdown__digit-char";
	char.textContent = ch;
	digit.track.replaceChildren(char);
	digit.current = ch;
}

/**
 * リールの数字を上下スライドで入れ替える
 * カウントダウン（減る方向）は新しい数字が上から降りてきて古い数字が
 * 下へ抜け、年の増加は新しい数字が下から上がってきて古い数字が上へ抜ける。
 * @param digit - 対象リール
 * @param ch - 新しい文字
 * @param direction - "down" は新数字が上から、"up" は下から入る
 * @param delayMs - 開始をずらす時間（桁ごとの時差用）
 */
function rollDigit(digit: DigitRefs, ch: string, direction: "down" | "up", delayMs = 0): void {
	if (digit.current === ch) return;
	if (digit.current === null || prefersReducedMotion()) {
		setDigitStatic(digit, ch);
		return;
	}
	if (digit.timer !== null) window.clearTimeout(digit.timer);
	const oldChar = document.createElement("span");
	oldChar.className = "new-year-countdown__digit-char";
	oldChar.textContent = digit.current;
	const newChar = document.createElement("span");
	newChar.className = "new-year-countdown__digit-char";
	newChar.textContent = ch;
	// down: [新, 旧] を -1桁分ずらして旧を見せ、0へ戻すと新が降りてくる
	// up:   [旧, 新] を 0 で旧を見せ、-1桁分へ動かすと新が上がってくる
	digit.track.classList.remove("is-rolling");
	digit.track.style.transitionDelay = "";
	digit.track.replaceChildren(...(direction === "down" ? [newChar, oldChar] : [oldChar, newChar]));
	digit.track.style.transform = direction === "down" ? "translateY(-1.05em)" : "translateY(0)";
	digit.current = ch;
	void digit.track.offsetWidth;
	digit.track.classList.add("is-rolling");
	digit.track.style.transitionDelay = `${delayMs}ms`;
	digit.track.style.transform = direction === "down" ? "translateY(0)" : "translateY(-1.05em)";
	digit.timer = window.setTimeout(() => setDigitStatic(digit, ch), delayMs + 560);
}

/**
 * 単位（日・時・分・秒）1つ分のDOMを作る
 * @param unitLabel - 単位の表示名
 * @param digitCount - 桁数
 * @returns ルート要素とリールへの参照
 */
function createUnit(unitLabel: string, digitCount: number): UnitRefs {
	const root = document.createElement("span");
	root.className = "new-year-countdown__unit";

	const value = document.createElement("span");
	value.className = "new-year-countdown__value";
	const digits = Array.from({ length: digitCount }, () => createDigit());
	value.append(...digits.map((d) => d.root));

	const label = document.createElement("span");
	label.className = "new-year-countdown__unit-label";
	label.textContent = unitLabel;

	root.append(value, label);
	return { root, value, digits, text: "" };
}

/**
 * 単位の表示をリールで更新する。変わった桁だけがスライドする
 * @param unit - 対象単位
 * @param text - 新しい文字列（数字のみ）
 */
function setUnit(unit: UnitRefs, text: string): void {
	if (unit.text === text) return;
	if (unit.digits.length !== text.length) {
		unit.digits = Array.from({ length: text.length }, () => createDigit());
		unit.value.replaceChildren(...unit.digits.map((d) => d.root));
	}
	[...text].forEach((ch, i) => rollDigit(unit.digits[i], ch, "down"));
	unit.text = text;
}

/**
 * 振動ボタンの表示を現在の有効化状態に合わせる
 * @param button - 対象ボタン
 */
function updateVibrateButton(button: HTMLButtonElement): void {
	button.setAttribute("aria-pressed", vibrationArmed === true ? "true" : "false");
	button.textContent =
		vibrationArmed === true
			? "年越しの振動 ON"
			: vibrationArmed === false
				? "年越しの振動 OFF"
				: "年越しに振動させる";
}

/**
 * 振動の有効化／無効化を切り替える
 * 有効化のタップ自体がブラウザのユーザー操作条件を満たし、その場で
 * 短く振動させて鳴ることを確認できる。年越しのモールス振動は
 * この操作があったページでのみブロックされずに鳴る。
 */
function toggleVibration(): void {
	if (!refs) return;
	if (vibrationArmed === true) {
		vibrationArmed = false;
		try {
			navigator.vibrate(0);
		} catch {
			// 止められなくても状態表示はOFFにする
		}
	} else {
		vibrationArmed = true;
		try {
			// テスト振動。false が返る環境では鳴らないことを表示で伝える
			if (!navigator.vibrate([70, 60, 70])) {
				refs.vibrateButton.textContent = "この環境では振動できません";
				refs.vibrateButton.setAttribute("aria-pressed", "false");
				vibrationArmed = false;
				return;
			}
		} catch {
			refs.vibrateButton.textContent = "この環境では振動できません";
			refs.vibrateButton.setAttribute("aria-pressed", "false");
			vibrationArmed = false;
			return;
		}
	}
	updateVibrateButton(refs.vibrateButton);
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
	const days = createUnit("日", 1);
	const hours = createUnit("時間", 2);
	const minutes = createUnit("分", 2);
	const seconds = createUnit("秒", 2);
	unitsRoot.append(days.root, hours.root, minutes.root, seconds.root);

	const progress = document.createElement("div");
	progress.className = "new-year-countdown__progress";
	progress.setAttribute("aria-hidden", "true");
	const progressFill = document.createElement("div");
	progressFill.className = "new-year-countdown__progress-fill";
	progress.appendChild(progressFill);

	const greeting = document.createElement("div");
	greeting.className = "new-year-countdown__greeting";
	greeting.hidden = true;
	const greetingYear = document.createElement("span");
	greetingYear.className = "new-year-countdown__greeting-year";
	const greetingYearDigits = Array.from({ length: 4 }, () => createDigit());
	const greetingYearSuffix = document.createElement("span");
	greetingYearSuffix.textContent = "年";
	greetingYear.append(...greetingYearDigits.map((d) => d.root), greetingYearSuffix);

	const greetingText = document.createElement("span");
	greetingText.className = "new-year-countdown__greeting-text";
	greetingText.setAttribute("aria-label", "あけましておめでとうございます");
	[..."あけましておめでとうございます"].forEach((ch, i) => {
		const char = document.createElement("span");
		char.className = "new-year-countdown__greeting-char";
		char.setAttribute("aria-hidden", "true");
		char.style.animationDelay = `${i * 45}ms`;
		char.textContent = ch;
		greetingText.appendChild(char);
	});

	greeting.append(greetingYear, greetingText);

	// 振動の有効化ボタン。一度もタップされていないページではブラウザが
	// navigator.vibrate をブロックするので、年越し前にここで有効化してもらう。
	// 押した瞬間に短く振動させて、その場で鳴ることを確認できるようにする。
	const vibrateButton = document.createElement("button");
	vibrateButton.type = "button";
	vibrateButton.className = "new-year-countdown__vibrate";
	vibrateButton.hidden = typeof navigator.vibrate !== "function";
	vibrateButton.addEventListener("click", toggleVibration);
	updateVibrateButton(vibrateButton);

	const close = document.createElement("button");
	close.type = "button";
	close.className = "new-year-countdown__close";
	close.setAttribute("aria-label", "カウントダウンを閉じる");
	close.textContent = "×";
	close.addEventListener("click", dismiss);

	root.append(label, unitsRoot, progress, greeting, vibrateButton, close);
	return {
		root,
		label,
		unitsRoot,
		units: { days, hours, minutes, seconds },
		greeting,
		greetingYearDigits,
		vibrateButton,
		progressFill,
	};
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
	setUnit(refs.units.days, String(days));
	setUnit(refs.units.hours, pad(hours));
	setUnit(refs.units.minutes, pad(minutes));
	setUnit(refs.units.seconds, pad(seconds));
	refs.root.classList.toggle("is-final-minute", remainingMs <= 60_000);
	const final10 = remainingMs <= 10_000;
	if (!final10) pulseSyncPending = true;
	refs.root.classList.toggle("is-final-10", final10);
	if (final10 && pulseSyncPending) {
		// 発光の山を秒が切り替わる瞬間（残りが整数秒になる点）に合わせる。
		// 一度外して付け直し、負の遅延で位相をそろえてから開始する
		pulseSyncPending = false;
		const phaseMs = (10_000 - remainingMs) % 1000;
		refs.root.classList.remove("is-final-10");
		refs.root.style.setProperty("--new-year-pulse-delay", `${-phaseMs}ms`);
		void refs.root.offsetWidth;
		refs.root.classList.add("is-final-10");
	}
	// 最後の1分は金色の進捗バーが満ちていく
	refs.progressFill.style.width =
		remainingMs <= 60_000 ? `${Math.min(100, Math.max(0, (1 - remainingMs / 60_000) * 100))}%` : "0%";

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
 * HAPPY NEW YEAR をモールス信号で振動させる（表記は出さない）
 * 一度もタップされていないページではブラウザが vibrate をブロックする
 * ため、事前に振動ボタンで有効化してもらうのが本線。未操作でも
 * ページのどこかをタップ済みなら鳴るので試行はする。明示的にOFFに
 * された場合と、未操作かつ動きを減らす設定の場合だけ鳴らさない。
 * 有効化済みなら動きを減らす設定でも鳴らす（本人の明示的な選択のため）。
 */
function playMorse(): void {
	if (morsePlayed || vibrationArmed === false) return;
	if (vibrationArmed !== true && prefersReducedMotion()) return;
	if (typeof navigator.vibrate !== "function") return;
	morsePlayed = true;
	const pattern: number[] = [];
	MORSE_WORDS.forEach((word, wordIndex) => {
		word.forEach((letter, letterIndex) => {
			[...letter].forEach((symbol, symbolPos) => {
				pattern.push((symbol === "." ? 1 : 3) * MORSE_UNIT_MS);
				if (symbolPos < letter.length - 1) pattern.push(MORSE_UNIT_MS);
			});
			if (letterIndex < word.length - 1) pattern.push(MORSE_UNIT_MS * 3);
		});
		if (wordIndex < MORSE_WORDS.length - 1) pattern.push(MORSE_UNIT_MS * 7);
	});
	try {
		navigator.vibrate(pattern);
	} catch {
		// 振動できない環境では何もしない
	}
}

/**
 * モールス振動を止める（閉じたとき・ページ遷移時）
 */
function stopMorse(): void {
	if (typeof navigator.vibrate === "function") {
		try {
			navigator.vibrate(0);
		} catch {
			// 止められなくても表示側は止まっている
		}
	}
}

/**
 * 挨拶表示に切り替える
 * 年は前年の数字から新年の数字へ、桁ごとに時差を付けて入れ替える。
 * 変わらない桁は軽く光らせて、年が切り替わったことを伝える。
 * @param animateYear - 年の入れ替えとモールスを再生するか（年明けの瞬間だけ）
 */
function renderGreeting(animateYear = false): void {
	if (!refs || targetMs === null || celebrationYear === null) return;
	refs.root.classList.remove("is-final-minute", "is-final-10");
	refs.root.style.removeProperty("--new-year-pulse-delay");
	refs.vibrateButton.hidden = true;
	refs.root.classList.add("is-greeting");
	refs.root.setAttribute("role", "status");
	refs.root.removeAttribute("aria-live");
	refs.root.removeAttribute("aria-label");
	setText(refs.label, "HAPPY NEW YEAR");
	const prevYear = String(celebrationYear - 1).padStart(4, "0");
	const nextYear = String(celebrationYear).padStart(4, "0");
	if (animateYear && !yearAnimated && !prefersReducedMotion()) {
		yearAnimated = true;
		refs.greetingYearDigits.forEach((digit, i) => {
			setDigitStatic(digit, prevYear[i]);
			if (prevYear[i] === nextYear[i]) {
				digit.root.classList.add("is-year-glow");
				digit.root.style.animationDelay = `${i * 140}ms`;
			} else {
				rollDigit(digit, nextYear[i], "up", i * 140);
			}
		});
	} else {
		refs.greetingYearDigits.forEach((digit, i) => setDigitStatic(digit, nextYear[i]));
	}
	refs.greeting.hidden = false;
	refs.unitsRoot.hidden = true;
	if (animateYear) playMorse();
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
	stopMorse();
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
	renderGreeting(true);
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
		// 裏で止まっていた発光アニメーションの位相を秒境界へ合わせ直す
		pulseSyncPending = true;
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
