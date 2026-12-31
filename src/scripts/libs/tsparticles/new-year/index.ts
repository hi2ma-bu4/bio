import { loadBasic } from "@tsparticles/basic";
import type { Engine } from "@tsparticles/engine";
import { loadImageShape } from "@tsparticles/shape-image";
import { loadRollUpdater } from "@tsparticles/updater-roll";
import { loadTiltUpdater } from "@tsparticles/updater-tilt";
import { loadWobbleUpdater } from "@tsparticles/updater-wobble";
import { addStyle } from "../../ui-utils";
import { initOptions } from "./options.js";
import themeGoldStyles from "./theme-gold.css?inline";

const THEME_STYLE_ID = "theme-gold-style";

/**
 * 新年（紙吹雪・金粉）プリセットをロードする
 * theme-gold は通常時に読み込まないよう、ここでだけ注入する。
 * ページ遷移で head が差し替わっても残るよう、呼び出しのたびに
 * 注入し直す（addStyle は同じIDなら上書きするだけ）。
 * @param engine - tsparticlesエンジン
 * @param refresh - ロード後にリフレッシュするかどうか
 */
export async function loadNewYearPreset(engine: Engine, refresh = true): Promise<void> {
	addStyle(themeGoldStyles, THEME_STYLE_ID);

	await loadBasic(engine, false);
	await loadImageShape(engine, false);
	await loadRollUpdater(engine, false);
	await loadTiltUpdater(engine, false);
	await loadWobbleUpdater(engine, false);

	await engine.addPreset("new-year", initOptions(engine), false);

	await engine.refresh(refresh);
}
