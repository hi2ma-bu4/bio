// 共通ユーティリティ: スクロールロックとフォーカストラップ
let _savedBodyStyle: { position: string; top: string; overflow: string } | null = null;
let _scrollTop = 0;
let _lockCount = 0;

/**
 * bodyのスクロールをロックする
 */
export function lockBodyScroll() {
	_lockCount++;
	if (_lockCount > 1) return;
	_scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
	_savedBodyStyle = {
		position: document.body.style.position || "",
		top: document.body.style.top || "",
		overflow: document.body.style.overflow || "",
	};
	document.body.style.position = "fixed";
	document.body.style.top = `-${_scrollTop}px`;
	document.body.style.overflow = "hidden";
	document.documentElement.classList.add("no-scroll");
}

/**
 * bodyのスクロールのロックを解除する
 */
export function unlockBodyScroll() {
	if (_lockCount > 0) _lockCount--;
	if (_lockCount > 0) return;
	if (_savedBodyStyle) {
		document.body.style.position = _savedBodyStyle.position;
		document.body.style.top = _savedBodyStyle.top;
		document.body.style.overflow = _savedBodyStyle.overflow;
		window.scrollTo(0, _scrollTop);
		_savedBodyStyle = null;
	}
	document.documentElement.classList.remove("no-scroll");
}

/**
 * 指定した要素内のフォーカス可能な要素を全て取得する
 * @param el - 対象の要素
 * @returns フォーカス可能な要素の配列
 */
export function getFocusable(el: Element) {
	return Array.from(el.querySelectorAll<HTMLElement>("a,button,input,textarea,select,[tabindex]")).filter((e) => {
		if (e.hasAttribute("disabled")) return false;
		if (e.getAttribute("type") === "hidden") return false;
		return true;
	});
}

// キーボードヘルパー
/**
 * Tabキーかどうかを判定する
 * @param e - キーボードイベント
 * @returns Tabキーであれば true
 */
export function isTabKey(e: KeyboardEvent) {
	return e.key === "Tab" || (e as any).keyCode === 9;
}

/**
 * Enterキーかどうかを判定する
 * @param e - キーボードイベント
 * @returns Enterキーであれば true
 */
export function isEnterKey(e: KeyboardEvent) {
	return e.key === "Enter" || (e as any).keyCode === 13;
}

/**
 * Spaceキーかどうかを判定する
 * @param e - キーボードイベント
 * @returns Spaceキーであれば true
 */
export function isSpaceKey(e: KeyboardEvent) {
	return e.key === " " || e.key === "Space" || (e as any).keyCode === 32;
}

/**
 * Escapeキーかどうかを判定する
 * @param e - キーボードイベント
 * @returns Escapeキーであれば true
 */
export function isEscapeKey(e: KeyboardEvent) {
	return e.key === "Escape" || e.key === "Esc" || (e as any).keyCode === 27;
}

// コントロールの有効化キー: Enter または Space
/**
 * 活性化キー（EnterまたはSpace）かどうかを判定する
 * @param e - キーボードイベント
 * @returns 活性化キーであれば true
 */
export function isActivationKey(e: KeyboardEvent) {
	return isEnterKey(e) || isSpaceKey(e);
}

/**
 * 指定した要素内でfocusを閉じ込めるトラップを作成する
 * @param nav - 対象の要素
 * @returns トラップ制御オブジェクト
 */
export function createFocusTrap(nav: HTMLElement) {
	let _keydownHandler: ((e: KeyboardEvent) => void) | null = null;

	function activate() {
		if (!nav) return;
		_keydownHandler = (e: KeyboardEvent) => {
			if (!isTabKey(e)) return;
			const focusables = getFocusable(nav);
			if (focusables.length === 0) {
				e.preventDefault();
				return;
			}
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			const active = document.activeElement as HTMLElement | null;

			if (e.shiftKey) {
				if (!active || active === first || !nav.contains(active)) {
					e.preventDefault();
					last.focus();
				}
			} else {
				if (!active || active === last || !nav.contains(active)) {
					e.preventDefault();
					first.focus();
				}
			}
		};
		document.addEventListener("keydown", _keydownHandler);
	}

	function deactivate() {
		if (_keydownHandler) {
			document.removeEventListener("keydown", _keydownHandler);
			_keydownHandler = null;
		}
	}

	function focusFirst() {
		const focusables = getFocusable(nav);
		if (focusables.length > 0) focusables[0].focus();
	}

	return { activate, deactivate, focusFirst };
}

/**
 * ESCキーが押された際のリスナーを登録する
 * @param onClose - 実行するコールバック関数
 * @returns 解除用の関数
 */
export function addEscapeListener(onClose: () => void) {
	const _handler = (e: KeyboardEvent) => {
		if (!isEscapeKey(e)) return;
		onClose();
	};

	document.addEventListener("keydown", _handler);

	return () => {
		document.removeEventListener("keydown", _handler);
	};
}

/**
 * <head> に <style> 要素を追加します
 * @param css - CSS 文字列
 * @param id - スタイル要素のオプション ID。指定しない場合はランダムな ID が生成されます。
 * @returns 作成されたスタイル要素の ID。
 */
export function addStyle(css: string, id?: string): string {
	const styleId = id || `style-${Math.random().toString(36).slice(2, 11)}`;
	let style = document.getElementById(styleId) as HTMLStyleElement | null;
	if (!style) {
		style = document.createElement("style");
		style.id = styleId;
		document.head.appendChild(style);
	}
	style.textContent = css;
	return styleId;
}

/**
 * 指定された ID の <style> 要素を削除します
 * @param id - 削除するスタイル要素の ID。
 */
export function removeStyle(id: string): void {
	const style = document.getElementById(id);
	if (style && style.tagName === "STYLE") {
		style.remove();
	}
}

/**
 * フォントを非同期でロードし、スタイルを適用する
 * @param fontName - フォント名
 * @param fontUrl - フォントファイルのURL
 * @param querySelector - スタイルを適用するセレクタ
 * @returns 初期化関数
 */
export async function loadFont(fontName: string, fontUrl: string, querySelector: string = "html, body, *"): Promise<(() => void) | null> {
	const ext = fontUrl.split(".").pop()?.split("?").shift()?.toLowerCase();

	let fontFormat;
	switch (ext) {
		case "woff2":
			fontFormat = "woff2";
			break;
		case "woff":
			fontFormat = "woff";
			break;
		case "ttf":
			fontFormat = "truetype";
			break;
		case "otf":
			fontFormat = "opentype";
			break;
		case "eot":
			fontFormat = "embedded-opentype";
			break;
		case "svg":
			fontFormat = "svg";
			break;
		default:
			throw new Error(`Unsupported font format: ${ext}`);
	}
	const font = new FontFace(fontName, `url("${fontUrl}") format("${fontFormat}")`);

	try {
		const f: FontFace = await font.load();
		document.fonts.add(f);

		function init() {
			addStyle(`${querySelector} {font-family: "${fontName}", var(--base-font) !important;}`, `loadFont-${fontName}`);
		}
		return init;
	} catch (e) {
		console.warn("font load err", e);
	}
	return null;
}
