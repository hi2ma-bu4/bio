import { loadBasic } from "@tsparticles/basic";
import type { Engine } from "@tsparticles/engine";
import { loadRollUpdater } from "@tsparticles/updater-roll";
import { loadTiltUpdater } from "@tsparticles/updater-tilt";
import { loadWobbleUpdater } from "@tsparticles/updater-wobble";
import { initOptions } from "./options.js";

/**
 * 新年（紙吹雪・金粉）プリセットをロードする
 * @param engine - tsparticlesエンジン
 * @param refresh - ロード後にリフレッシュするかどうか
 */
export async function loadNewYearPreset(engine: Engine, refresh = true): Promise<void> {
	// theme-gold は通常時に読み込まないよう、ここでだけ注入する
	if (!document.getElementById("theme-gold-style")) {
		const style = document.createElement("style");
		style.id = "theme-gold-style";
		style.textContent = `.theme-gold{--color-primary-100:var(--color-yellow-100);--color-primary-200:var(--color-yellow-200);--color-primary-400:var(--color-yellow-400);--color-primary-500:var(--color-yellow-500);--color-primary-600:var(--color-yellow-600);--color-primary-700:var(--color-yellow-700);--color-primary-800:var(--color-yellow-800);--color-primary-900:var(--color-yellow-900);--color-secondary-500:var(--color-red-500);--color-secondary-600:var(--color-red-600);}`;
		document.head.appendChild(style);
	}
	await loadBasic(engine, false);
	await loadRollUpdater(engine, false);
	await loadTiltUpdater(engine, false);
	await loadWobbleUpdater(engine, false);

	await engine.addPreset("new-year", initOptions(engine), false);

	await engine.refresh(refresh);
}
