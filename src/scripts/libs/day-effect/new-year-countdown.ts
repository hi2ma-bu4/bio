import { addStyle, removeStyle } from "../ui-utils";
import countdownStyles from "./new-year-countdown.css?inline";

const OVERLAY_ID = "new-year-countdown";
const STYLE_ID = "new-year-countdown-style";

let timer: number | null = null;
let overlay: HTMLElement | null = null;
let celebrated = false;

/**
 * 次の年明け（1月1日0時、ローカル時刻）を返す
 * ?newyear-countdown=<秒> があれば確認用にその秒数後を年明けとして扱う
 * @param now - 現在時刻
 * @returns 年明け時刻
 */
function nextNewYear(now: Date): Date {
	const demo = Number(new URLSearchParams(location.search).get("newyear-countdown"));
	if (Number.isFinite(demo) && demo > 0) {
		return new Date(now.getTime() + demo * 1000);
	}
	return new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
}

/**
 * 残り時間を HH:MM:SS 形式にする
 * @param ms - 残りミリ秒
 * @returns 形式化した文字列
 */
function formatRemaining(ms: number): string {
	const total = Math.max(0, Math.ceil(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * 年明けの花火を開始する
 */
async function launchFireworks(): Promise<void> {
	const el = document.getElementById("bg-canvas");
	if (!el) return;
	const { tsParticles } = await import("@tsparticles/engine");
	const { loadFireworksPreset } = await import("../tsparticles/fireworks");
	await loadFireworksPreset(tsParticles);
	await tsParticles.load({
		id: "bg-canvas",
		options: {
			preset: "fireworks",
		},
	});
}

/**
 * 年明けの挨拶表示に切り替え、花火を上げる
 */
function celebrate(): void {
	if (celebrated) return;
	celebrated = true;
	if (timer !== null) {
		window.clearInterval(timer);
		timer = null;
	}
	if (overlay) {
		overlay.classList.add("new-year-countdown--greeting");
		overlay.innerHTML = `
			<span class="new-year-countdown__label">HAPPY NEW YEAR</span>
			<span class="new-year-countdown__time">あけましておめでとうございます</span>
		`;
	}
	void launchFireworks();
}

/**
 * 大晦日の年越しカウントダウンを開始する
 * 0時を跨いだら挨拶表示＋花火に切り替わる
 */
export function startNewYearCountdown(): void {
	stopNewYearCountdown();
	celebrated = false;
	addStyle(countdownStyles, STYLE_ID);

	overlay = document.createElement("div");
	overlay.id = OVERLAY_ID;
	overlay.className = "new-year-countdown";
	overlay.setAttribute("role", "timer");
	overlay.setAttribute("aria-label", "年越しカウントダウン");
	document.body.appendChild(overlay);

	const target = nextNewYear(new Date());

	/**
	 * 残り時間を描画する
	 */
	function tick(): void {
		const remaining = target.getTime() - Date.now();
		if (remaining <= 0) {
			celebrate();
			return;
		}
		if (overlay) {
			overlay.innerHTML = `
				<span class="new-year-countdown__label">年越しまで</span>
				<span class="new-year-countdown__time">${formatRemaining(remaining)}</span>
			`;
		}
	}

	tick();
	if (!celebrated) {
		timer = window.setInterval(tick, 250);
	}
}

/**
 * 年越しカウントダウンを停止する
 */
export function stopNewYearCountdown(): void {
	if (timer !== null) {
		window.clearInterval(timer);
		timer = null;
	}
	overlay?.remove();
	overlay = null;
	removeStyle(STYLE_ID);
}
