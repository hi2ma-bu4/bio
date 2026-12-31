import { addStyle } from "../ui-utils";
import themeGoldStyles from "./theme-gold.css?inline";

const THEME_STYLE_ID = "theme-gold-style";

/**
 * theme-gold のCSSを注入する
 * 通常時に読み込まないよう、新年表示のときだけ注入する。
 * ページ遷移で head が差し替わると注入 style が消えるため、
 * 遷移のたびに呼び直す（addStyle は同じIDなら上書きするだけ）。
 * tsparticles のプリセットとは分けてあるので、注入だけなら
 * パーティクル側を読み込むことはない。
 */
export function injectThemeGoldStyle(): void {
	addStyle(themeGoldStyles, THEME_STYLE_ID);
}
