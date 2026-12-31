import { styledLog } from "../styledConsole";

let newYearGreetingShown = false;

/**
 * 新年の挨拶をトーストとコンソールに出す
 * ページ遷移のたびに出ると煩いため、読み込みごとに一度だけ出す。
 * トーストは長文対応が不明なため「。」で分けて順に出す。
 */
export async function showNewYearGreeting(): Promise<void> {
	if (newYearGreetingShown) return;
	newYearGreetingShown = true;

	// 12月に表示された場合は翌年を祝う年とする
	const now = new Date();
	const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
	const border = "✦ ✧ ✦ ✧ ✦ ✧ ✦ ✧ ✦ ✧ ✦ ✧ ✦\n";

	styledLog([
		{ text: border, style: "font-weight: bold; font-size: 16px;", mode: "gradient", gradientFrom: "#f6c453", gradientTo: "#e63946" },
		{ text: "🎍 あけましておめでとうございます 🎍\n", style: "font-weight: bold; font-size: 24px;", mode: "gradient", gradientFrom: "#e63946", gradientTo: "#f6c453" },
		{ text: `   HAPPY NEW YEAR ${year}\n`, style: "font-weight: bold; font-size: 20px; letter-spacing: 2px;", mode: "rainbow" },
		{ text: "今年もよろしくお願いします\n", style: "font-weight: bold; font-size: 16px;", mode: "gradient", gradientFrom: "#2a9d8f", gradientTo: "#f6c453" },
		{ text: border, style: "font-weight: bold; font-size: 16px;", mode: "gradient", gradientFrom: "#e63946", gradientTo: "#f6c453" },
	]);

	// 通常時は読み込まないよう、ここでだけ動的に読み込む
	const { showToast } = await import("../ui-toast");
	showToast("🎍 あけましておめでとうございます。", 3500);
	setTimeout(() => showToast("今年もよろしくお願いします。", 3500), 3700);
}

