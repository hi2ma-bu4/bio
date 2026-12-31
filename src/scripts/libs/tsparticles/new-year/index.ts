import { loadBasic } from "@tsparticles/basic";
import type { Engine } from "@tsparticles/engine";
import { loadImageShape } from "@tsparticles/shape-image";
import { loadRollUpdater } from "@tsparticles/updater-roll";
import { loadTiltUpdater } from "@tsparticles/updater-tilt";
import { loadWobbleUpdater } from "@tsparticles/updater-wobble";
import { initOptions } from "./options.js";

/**
 * 新年（紙吹雪・金粉）プリセットをロードする
 * theme-gold のCSS注入はここでは行わない。呼び出し側が
 * day-effect/theme-gold.ts の injectThemeGoldStyle で注入する。
 * @param engine - tsparticlesエンジン
 * @param refresh - ロード後にリフレッシュするかどうか
 */
export async function loadNewYearPreset(engine: Engine, refresh = true): Promise<void> {
	await loadBasic(engine, false);
	await loadImageShape(engine, false);
	await loadRollUpdater(engine, false);
	await loadTiltUpdater(engine, false);
	await loadWobbleUpdater(engine, false);

	await engine.addPreset("new-year", initOptions(engine), false);

	await engine.refresh(refresh);
}
