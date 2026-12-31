import { loadBasic } from "@tsparticles/basic";
import type { Engine } from "@tsparticles/engine";
import { loadImageShape } from "@tsparticles/shape-image";
import { loadRollUpdater } from "@tsparticles/updater-roll";
import { loadTiltUpdater } from "@tsparticles/updater-tilt";
import { loadWobbleUpdater } from "@tsparticles/updater-wobble";
import { addStyle } from "../../ui-utils";
import kadomatsuStyles from "./kadomatsu.css?inline";
import { initOptions } from "./options.js";

const KADOMATSU_STYLE_ID = "new-year-kadomatsu-style";
let kadomatsuStyleSyncRegistered = false;

/**
 * 門松の背景スタイルを入れる
 * 門松は新年表示だけの個別機能なので global.css には置かず、
 * このプリセットが読み込まれたときだけ注入する。
 * ページ遷移で head が差し替わると注入 style が消えるため、
 * 遷移のたびにスタイルだけ入れ直す（プリセットは再ロードしない）。
 * theme-gold 適用中だけ現れるセレクタなので、花火の先読みで
 * 入れても新年表示になるまでは見えない。
 */
function syncKadomatsuStyle(): void {
	addStyle(kadomatsuStyles, KADOMATSU_STYLE_ID);
	if (kadomatsuStyleSyncRegistered) return;
	kadomatsuStyleSyncRegistered = true;
	document.addEventListener("astro:after-swap", () => {
		addStyle(kadomatsuStyles, KADOMATSU_STYLE_ID);
	});
}

/**
 * 新年（紙吹雪・金粉）プリセットをロードする
 * theme-gold は global.css の共通テーマとして定義されているため、
 * ここではパーティクルの登録と門松の背景だけを行う。
 * @param engine - tsparticlesエンジン
 * @param refresh - ロード後にリフレッシュするかどうか
 */
export async function loadNewYearPreset(engine: Engine, refresh = true): Promise<void> {
	syncKadomatsuStyle();

	await loadBasic(engine, false);
	await loadImageShape(engine, false);
	await loadRollUpdater(engine, false);
	await loadTiltUpdater(engine, false);
	await loadWobbleUpdater(engine, false);

	await engine.addPreset("new-year", initOptions(engine), false);

	await engine.refresh(refresh);
}
