import Matter from "matter-js";

import { addStyle, removeStyle } from "../ui-utils";
import gravityStyles from "./gravity.css?inline";

// --- 型定義 ---
interface PhysicsBox {
	element: HTMLElement;
	placeholder: HTMLElement;
	body: Matter.Body;
	w: number;
	h: number;
	spawnX: number;
	offscreenSince: number | null;
}

interface PhysicsRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

// --- 定数 ---
const defaultSelectors: string[] = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "span", "a", "img", "button", "input", "li", "i"];
// div/label の形をした操作部品（カード全体がボタン、メニューラベル等）は、
// 中身だけ落とすと透明な当たり判定だけが元の場所に残るため、部品ごと対象にする。
const defaultInteractiveSelectors: string[] = ['[role="button"]', "label[for]"];
const MAX_PHYSICS_BOXES: number = 80;
const MIN_VISIBLE_RATIO: number = 0.6;
const DRAG_THRESHOLD: number = 5; // ピクセル
const RESPAWN_DELAY_MS: number = 1500;
const RESPAWN_TOP_OFFSET: number = 96;

interface ElementSnapshot {
	position: string;
	left: string;
	top: string;
	margin: string;
	width: string;
	height: string;
	zIndex: string;
	boxSizing: string;
	touchAction: string;
	transition: string;
	willChange: string;
	transform: string;
}

interface GravityElementWithCleanup extends HTMLElement {
	__gravityCleanup__?: () => void;
}

interface ViewportRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

// Matter.Mouse のイベントハンドラは型定義に無いため、リスナー着脱用に補う
interface GravityMouse extends Matter.Mouse {
	mousemove: (event: Event) => void;
	mousedown: (event: Event) => void;
	mouseup: (event: Event) => void;
	mousewheel: (event: Event) => void;
}

// --- ユーティリティ関数 ---

/**
 * 要素が直下にテキストノードを持っているか判定する
 * @param element - チェック対象の要素
 * @param minLength - 最小テキスト長
 * @returns 直下にテキストコンテンツがあれば true
 */
function hasDirectTextContent(element: HTMLElement, minLength: number = 3): boolean {
	const childNodes: NodeListOf<ChildNode> = element.childNodes;
	for (let i = 0; i < childNodes.length; i++) {
		const node: ChildNode = childNodes[i];
		// ノードタイプ 3 は Text Node
		if (node.nodeType === 3 && node.textContent) {
			if (node.textContent.trim().length >= minLength) {
				return true;
			}
		}
	}
	return false;
}

/**
 * 要素の深さを取得する
 * @param element - 対象の要素
 * @returns 要素のネストの深さ
 */
function getElementDepth(element: HTMLElement): number {
	let depth = 0;
	let current: HTMLElement | null = element.parentElement;
	while (current) {
		depth += 1;
		current = current.parentElement;
	}
	return depth;
}

/**
 * 対話可能な要素かどうかを判定する
 * @param element - 対象の要素
 * @returns 対話可能な要素であれば true
 */
function isInteractiveElement(element: HTMLElement): boolean {
	if (element.tabIndex >= 0) return true;

	const role = element.getAttribute("role");
	if (role === "button" || role === "link" || role === "menuitem" || role === "checkbox" || role === "radio" || role === "switch") {
		return true;
	}

	return ["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY", "LABEL", "DIALOG"].includes(element.tagName);
}

/**
 * 要素が視覚的な装飾を持っているかどうかを判定する
 * @param style - CSSスタイル
 * @returns 装飾があれば true
 */
function hasVisualBoxDecoration(style: CSSStyleDeclaration): boolean {
	const backgroundColor = style.backgroundColor;
	const hasBackground = backgroundColor !== "transparent" && backgroundColor !== "rgba(0, 0, 0, 0)";
	const hasBorder = parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderRightWidth) > 0 || parseFloat(style.borderBottomWidth) > 0 || parseFloat(style.borderLeftWidth) > 0;
	const hasPadding = parseFloat(style.paddingTop) > 0 || parseFloat(style.paddingRight) > 0 || parseFloat(style.paddingBottom) > 0 || parseFloat(style.paddingLeft) > 0;

	return hasBackground || hasBorder || hasPadding || style.boxShadow !== "none";
}

/**
 * DOMRectのリストから行数を計算する
 * @param rects - DOMRectの配列
 * @returns 行数
 */
function getRowCount(rects: DOMRect[]): number {
	const rows: number[] = [];

	rects.forEach((rect) => {
		const centerY = rect.top + rect.height / 2;
		const rowIndex = rows.findIndex((rowCenter) => Math.abs(rowCenter - centerY) <= 4);
		if (rowIndex >= 0) {
			rows[rowIndex] = (rows[rowIndex] + centerY) / 2;
			return;
		}

		rows.push(centerY);
	});

	return rows.length;
}

/**
 * DOMRectのリストを結合した外接矩形を取得する
 * @param rects - DOMRectの配列
 * @returns 結合された矩形、またはnull
 */
function getUnionRect(rects: DOMRect[]): PhysicsRect | null {
	if (rects.length === 0) return null;

	let left = rects[0].left;
	let top = rects[0].top;
	let right = rects[0].right;
	let bottom = rects[0].bottom;

	for (let i = 1; i < rects.length; i++) {
		const rect = rects[i];
		left = Math.min(left, rect.left);
		top = Math.min(top, rect.top);
		right = Math.max(right, rect.right);
		bottom = Math.max(bottom, rect.bottom);
	}

	return {
		left,
		top,
		width: right - left,
		height: bottom - top,
	};
}

/**
 * ビューポートの矩形情報を取得する
 * @returns ビューポートの矩形
 */
function getViewportRect(): ViewportRect {
	return {
		left: 0,
		top: 0,
		right: window.innerWidth,
		bottom: window.innerHeight,
	};
}

/**
 * 要素が支援技術から隠されているかどうかを判定する
 * @param element - 対象の要素
 * @returns 隠されていれば true
 */
function isAriaHidden(element: HTMLElement): boolean {
	let current: HTMLElement | null = element;
	while (current) {
		if (current.getAttribute("aria-hidden") === "true") return true;
		if (current.hasAttribute("inert")) return true;
		if (current instanceof HTMLDialogElement) return true;
		if (current.tagName === "TEMPLATE") return true;
		if (current.hasAttribute("data-gravity-ignore")) return true;
		current = current.parentElement;
	}
	return false;
}

/**
 * 色文字列の不透明度を取得する
 * @param color - CSSの色文字列
 * @returns 0〜1の不透明度
 */
function parseColorAlpha(color: string): number {
	if (color === "transparent") return 0;
	const rgba = color.match(/^rgba?\(([^)]+)\)$/);
	if (rgba) {
		const parts = rgba[1].split(/[,\s/]+/).filter(Boolean);
		return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
	}
	const slash = color.match(/\/\s*([\d.]+)(%?)\s*\)$/);
	if (slash) {
		const value = Number.parseFloat(slash[1]);
		return slash[2] === "%" ? value / 100 : value;
	}
	return 1;
}

/**
 * 画面上は見えない形で置かれた要素かどうかを判定する
 * @param element - 対象の要素
 * @returns sr-only等の不可視配置であれば true
 */
function isVisuallyHiddenPlacement(element: HTMLElement): boolean {
	let current: HTMLElement | null = element;
	while (current) {
		if (current.classList.contains("sr-only") || current.classList.contains("visually-hidden")) return true;
		const clipPath = window.getComputedStyle(current).clipPath;
		if (/^inset\(\s*(?:50%|100%)/.test(clipPath)) return true;
		current = current.parentElement;
	}
	return false;
}

/**
 * 直下以外も含め、実際に見えるテキストを持っているか判定する
 * @param element - 対象の要素
 * @returns 見えるテキストがあれば true
 */
function hasVisibleText(element: HTMLElement): boolean {
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode();
	while (node) {
		if (node.textContent?.trim()) {
			const parent = node.parentElement;
			if (parent && !isAriaHidden(parent) && !isVisuallyHiddenPlacement(parent)) {
				const parentStyle = window.getComputedStyle(parent);
				if (parentStyle.display !== "none" && parentStyle.visibility !== "hidden" && Number.parseFloat(parentStyle.opacity) > 0.01) {
					return true;
				}
			}
		}
		node = walker.nextNode();
	}
	return false;
}

/**
 * 要素自体に見える中身があるか判定する。
 * 透明な当たり判定だけの要素（空のspan、透明文字、装飾なしの箱）を落とさないための確認。
 * @param element - 対象の要素
 * @param style - 要素の計算済みスタイル
 * @returns 見える中身があれば true
 */
function hasVisualPresence(element: HTMLElement, style: CSSStyleDeclaration): boolean {
	if (["IMG", "INPUT", "SELECT", "TEXTAREA", "VIDEO", "CANVAS"].includes(element.tagName)) return true;
	if (element.querySelector("img, svg, canvas, video, picture")) return true;
	if (hasVisualBoxDecoration(style)) return true;
	// グラデーション文字（color: transparent + background-clip: text）もここで拾う
	if (style.backgroundImage !== "none") return true;
	for (const pseudo of ["::before", "::after"] as const) {
		const content = window.getComputedStyle(element, pseudo).content;
		if (content && content !== "none" && content !== "normal" && content !== '""' && content !== "''") return true;
	}
	return hasVisibleText(element) && parseColorAlpha(style.color) > 0.01;
}

/**
 * ビューポートと、overflowで切り取られる祖先を考慮した可視割合を取得する。
 * 閉じたアコーディオンの中身や画面外へ退避したメニューのように、
 * 矩形はあっても実際には見えていない要素を除外するために使う。
 * @param element - 対象の要素
 * @param rect - 要素の矩形
 * @param viewport - ビューポートの矩形
 * @returns 可視部分の幅・高さと、要素全体に対する割合
 */
function getVisibleSize(element: HTMLElement, rect: DOMRect, viewport: ViewportRect): { width: number; height: number; ratio: number } {
	let left = Math.max(rect.left, viewport.left);
	let top = Math.max(rect.top, viewport.top);
	let right = Math.min(rect.right, viewport.right);
	let bottom = Math.min(rect.bottom, viewport.bottom);

	let ancestor = element.parentElement;
	while (ancestor && ancestor !== document.documentElement) {
		const ancestorStyle = window.getComputedStyle(ancestor);
		const clipsX = ["hidden", "clip", "auto", "scroll"].includes(ancestorStyle.overflowX);
		const clipsY = ["hidden", "clip", "auto", "scroll"].includes(ancestorStyle.overflowY);
		if (clipsX || clipsY) {
			const ancestorRect = ancestor.getBoundingClientRect();
			if (clipsX) {
				left = Math.max(left, ancestorRect.left);
				right = Math.min(right, ancestorRect.right);
			}
			if (clipsY) {
				top = Math.max(top, ancestorRect.top);
				bottom = Math.min(bottom, ancestorRect.bottom);
			}
		}
		ancestor = ancestor.parentElement;
	}

	const width = Math.max(0, right - left);
	const height = Math.max(0, bottom - top);
	const area = rect.width * rect.height;
	return { width, height, ratio: area > 0 ? (width * height) / area : 0 };
}

/**
 * 要素がレンダリング可能（物理化対象）かどうかを判定する。
 * ページが長くなっても画面内に見えているものだけを対象にする。
 * 画面外の要素まで物理化すると、床より下から延々と降ってきて画面を埋めるため。
 * @param element - 対象の要素
 * @param viewport - ビューポートの矩形
 * @returns レンダリング可能であれば true
 */
function isRenderableElement(element: HTMLElement, viewport: ViewportRect): boolean {
	if (!element.isConnected) return false;
	if (element.tagName === "DIALOG" || element.tagName === "TEMPLATE") return false;
	if (element instanceof HTMLInputElement && element.type === "hidden") return false;
	if (isAriaHidden(element)) return false;
	if (isVisuallyHiddenPlacement(element)) return false;
	// サイドバーメニューの中身はページコンテンツではない。
	// メニューが開いた状態で開始・再開したときに中身が落ちると操作できなくなる。
	if (element.closest("#mobile-nav")) return false;

	const style = window.getComputedStyle(element);
	if (style.display === "none") return false;
	if (style.visibility === "hidden" || style.visibility === "collapse") return false;
	if (style.contentVisibility === "hidden") return false;
	if (style.pointerEvents === "none") return false;

	// 祖先のopacityは子で打ち消せないため、積で見る
	let opacity = 1;
	let current: HTMLElement | null = element;
	while (current) {
		const currentStyle = current === element ? style : window.getComputedStyle(current);
		if (currentStyle.display === "none" || currentStyle.contentVisibility === "hidden") return false;
		opacity *= Number.parseFloat(currentStyle.opacity);
		if (opacity <= 0.01) return false;
		if (current.tagName === "DETAILS" && !(current as HTMLDetailsElement).open && element.tagName !== "SUMMARY") return false;
		current = current.parentElement;
	}

	const rect = element.getBoundingClientRect();
	if (rect.width <= 5 || rect.height <= 5) return false;
	// 画面に収まらない大きさの箱は、積み上がると画面を塞いで操作できなくなる
	if (rect.width > viewport.right - viewport.left + 4) return false;
	if (rect.height > (viewport.bottom - viewport.top) * 0.85) return false;

	const visible = getVisibleSize(element, rect, viewport);
	if (visible.width <= 5 || visible.height <= 5 || visible.ratio < MIN_VISIBLE_RATIO) return false;

	return hasVisualPresence(element, style);
}

/**
 * 物理演算に使用する矩形情報を取得する
 * @param element - 対象の要素
 * @returns 物理演算用矩形
 */
function getPhysicsRect(element: HTMLElement): PhysicsRect {
	const rect = element.getBoundingClientRect();
	const fallbackRect: PhysicsRect = {
		left: rect.left,
		top: rect.top,
		width: rect.width,
		height: rect.height,
	};

	if (!hasDirectTextContent(element)) return fallbackRect;
	if (["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "IMG", "DIALOG"].includes(element.tagName)) return fallbackRect;

	const style = window.getComputedStyle(element);
	if (hasVisualBoxDecoration(style)) return fallbackRect;

	const range = document.createRange();
	range.selectNodeContents(element);

	const textRects = Array.from(range.getClientRects()).filter((clientRect) => clientRect.width > 1 && clientRect.height > 1);
	if (textRects.length === 0) return fallbackRect;
	if (getRowCount(textRects) !== 1) return fallbackRect;

	const unionRect = getUnionRect(textRects);
	if (!unionRect) return fallbackRect;

	const right = Math.min(rect.right, unionRect.left + unionRect.width);
	const bottom = Math.min(rect.bottom, unionRect.top + unionRect.height);
	const left = Math.max(rect.left, unionRect.left);
	const top = Math.max(rect.top, unionRect.top);
	const width = right - left;
	const height = bottom - top;

	if (width <= 5 || height <= 5) return fallbackRect;
	if (rect.width - width < 8 && rect.height - height < 4) return fallbackRect;

	return {
		left,
		top,
		width,
		height,
	};
}

/**
 * クリック/ドラッグを判別し、ドラッグの場合はイベントをブロックするロジックを要素に付与
 * @param el - 対象のHTMLElement
 */
function attachSmartClick(el: HTMLElement): void {
	let startX: number = 0;
	let startY: number = 0;
	let moved = false;
	let suppressNativeClickUntil = 0;

	const shouldTreatAsTap = (x: number, y: number): boolean => {
		const dx = x - startX;
		const dy = y - startY;
		const dist = Math.sqrt(dx * dx + dy * dy);
		return dist <= DRAG_THRESHOLD;
	};

	// 掴んだ瞬間に物理で要素がずれるため、離した位置が要素の外になり、
	// ブラウザのclickが共通の祖先へ飛んで操作部品に届かないことがある
	// （Worksカードをクリックしてもモーダルが開かない等）。
	// 押した位置から動かさずに離したら、離した位置によらず
	// 押した要素へのクリックとして扱う。移動の追跡も要素外まで行うため
	// windowで受ける。
	const handlePointerMove = (e: PointerEvent) => {
		if (moved) return;
		moved = !shouldTreatAsTap(e.clientX, e.clientY);
	};
	const detachWindowListeners = (): void => {
		window.removeEventListener("pointermove", handlePointerMove);
		window.removeEventListener("pointerup", handlePointerUp);
		window.removeEventListener("pointercancel", handlePointerCancel);
	};
	const handlePointerUp = (e: PointerEvent) => {
		detachWindowListeners();
		if (moved || !shouldTreatAsTap(e.clientX, e.clientY) || !isInteractiveElement(el)) return;

		suppressNativeClickUntil = performance.now() + 450;
		window.setTimeout(() => {
			if (document.contains(el)) {
				el.click();
			}
		}, 0);
	};
	const handlePointerCancel = () => {
		moved = true;
		detachWindowListeners();
	};
	const handlePointerDown = (e: PointerEvent) => {
		startX = e.clientX;
		startY = e.clientY;
		moved = false;
		window.addEventListener("pointermove", handlePointerMove, { passive: true });
		window.addEventListener("pointerup", handlePointerUp, { passive: true });
		window.addEventListener("pointercancel", handlePointerCancel, { passive: true });
	};
	const handleClick = (e: MouseEvent) => {
		if (performance.now() < suppressNativeClickUntil && e.detail !== 0) {
			e.preventDefault();
			e.stopPropagation();
			return false;
		}

		// キーボード操作や el.click() による合成クリックは座標を持たないため、そのまま許可する。
		if (e.detail === 0) {
			return;
		}

		if (moved || !shouldTreatAsTap(e.clientX, e.clientY)) {
			// ドラッグと判定されたら機能をブロック
			e.preventDefault();
			e.stopPropagation();
			return false;
		}
		// クリックと判定されたら機能を許可
	};

	el.addEventListener("pointerdown", handlePointerDown, { passive: true });
	el.addEventListener("click", handleClick, true);

	(el as GravityElementWithCleanup).__gravityCleanup__ = () => {
		el.removeEventListener("pointerdown", handlePointerDown);
		detachWindowListeners();
		el.removeEventListener("click", handleClick, true);
	};
}

// --- メイン関数 ---
let activeCleanup: (() => void) | null = null;

/**
 * 物理エンジンの初期化とDOM要素への適用を行う関数 (TS Module Export)
 * @param selectors - 物理化対象のCSSセレクタ（例: 'p, h1', または ['p', '.custom-box']）
 */
export function initializePhysicsEngine(selectors: string[] | string = defaultSelectors): void {
	stopPhysicsEngine();

	// Matter.jsのモジュールエイリアス
	const { Engine, Runner, World, Bodies, Body, Mouse, MouseConstraint, Composite } = Matter;

	const engine: Matter.Engine = Engine.create({ enableSleeping: true });
	const world: Matter.World = engine.world;
	let width: number = window.innerWidth;
	let height: number = window.innerHeight;

	// 落ちた要素は画面座標に固定されるため、背後のページがスクロールすると
	// 見えている内容と物理の位置がずれる。実行中はスクロールを止める。
	// メニューを開いたままページ遷移すると、遷移先でメニューが閉じる前に
	// ここが再開することがある。その時点のbodyはメニューのスクロールロック
	// （overflow: hidden）なので、それを通常状態として覚えると停止後も
	// スクロールできないままになる。
	const menuToggleAtStart = document.getElementById("mobile-menu-toggle") as HTMLInputElement | null;
	const menuOpenAtStart = menuToggleAtStart?.checked === true;
	const scrollSnapshot = {
		htmlOverflow: document.documentElement.style.overflow,
		bodyOverflow: menuOpenAtStart ? "" : document.body.style.overflow,
		overscrollBehavior: document.documentElement.style.overscrollBehavior,
	};
	document.documentElement.style.overflow = "hidden";
	document.body.style.overflow = "hidden";
	document.documentElement.style.overscrollBehavior = "none";

	// --- ターゲット要素の収集とフィルタリング ---

	const selectorArray: string[] = Array.isArray(selectors) ? selectors : [selectors];
	const effectiveSelectors: string[] = selectors === defaultSelectors ? [...selectorArray, ...defaultInteractiveSelectors] : selectorArray;
	const selectorString: string = effectiveSelectors.join(", ");

	// --- 壁と床 ---
	const wallThick: number = 200;
	let ceilingHeight = height;
	let walls: Matter.Body[] = [];
	const buildWalls = (): void => {
		walls.forEach((wall) => World.remove(world, wall));
		ceilingHeight = height;
		walls = [
			Bodies.rectangle(width / 2, 0 - ceilingHeight - wallThick / 2, width + wallThick * 2, wallThick, { isStatic: true }),
			Bodies.rectangle(width / 2, height + wallThick / 2, width + wallThick * 2, wallThick, { isStatic: true }),
			Bodies.rectangle(0 - wallThick / 2, height / 2, wallThick, height * 3, { isStatic: true }),
			Bodies.rectangle(width + wallThick / 2, height / 2, wallThick, height * 3, { isStatic: true }),
		];
		World.add(world, walls);
	};
	buildWalls();

	// --- マウス操作 ---
	const mouse = Mouse.create(document.body) as GravityMouse;
	const mouseConstraint: Matter.MouseConstraint = MouseConstraint.create(engine, {
		mouse: mouse,
		constraint: { stiffness: 0.2, damping: 0.1, render: { visible: false } },
	});
	World.add(world, mouseConstraint);

	// MatterのMouseはtouchstart/touchendでpreventDefaultするため、リスナーを
	// 残したまま止めると、その後のタップでclickが生成されなくなり、
	// メニューの閉じるボタンやリンクが一切効かず詰む。
	// clearSourceEventsは捕捉済みイベントを消すだけでリスナーは外れないため、
	// 自分で着脱する。一時停止（メニュー展開中）と停止の両方で外す。
	let mouseListenersAttached = true;
	const detachMouseListeners = (): void => {
		if (!mouseListenersAttached) return;
		mouseListenersAttached = false;
		mouse.element.removeEventListener("mousemove", mouse.mousemove);
		mouse.element.removeEventListener("mousedown", mouse.mousedown);
		mouse.element.removeEventListener("mouseup", mouse.mouseup);
		mouse.element.removeEventListener("wheel", mouse.mousewheel);
		mouse.element.removeEventListener("touchmove", mouse.mousemove);
		mouse.element.removeEventListener("touchstart", mouse.mousedown);
		mouse.element.removeEventListener("touchend", mouse.mouseup);
		Mouse.clearSourceEvents(mouse);
		mouse.button = -1;
		if (mouseConstraint.body) {
			mouseConstraint.constraint.bodyB = null;
		}
	};
	const attachMouseListeners = (): void => {
		if (mouseListenersAttached) return;
		mouseListenersAttached = true;
		Mouse.setElement(mouse, mouse.element);
	};

	const boxes: PhysicsBox[] = [];
	const boxByElement = new Map<HTMLElement, PhysicsBox>();
	const originalStyles = new Map<HTMLElement, ElementSnapshot>();
	let mutationObserver: MutationObserver | null = null;
	let syncFrameId: number | null = null;

	const getTargetElements = (): HTMLElement[] => {
		const currentViewport = getViewportRect();
		const rawElements: HTMLElement[] = [];

		document.querySelectorAll(selectorString).forEach((el) => {
			if (!(el instanceof HTMLElement)) return;
			if (isRenderableElement(el, currentViewport)) {
				rawElements.push(el);
			}
		});

		// 操作部品の一部だけが見えている場合、その中身だけ落として部品を解体しない。
		// 部品自体が候補になっていない（見え方が足りない・大きすぎる）なら中身も残す。
		const rawSet = new Set(rawElements);
		const wholeElements = rawElements.filter((element) => {
			const interactiveAncestor = element.parentElement?.closest('a, button, [role="button"], label[for]');
			return !interactiveAncestor || rawSet.has(interactiveAncestor as HTMLElement);
		});

		// 親子が両方候補のときの扱い:
		// - 操作部品（リンク・ボタン・カード全体のボタン）は部品ごと落とす
		// - 直下に文章がある要素（リンク入りの段落等）は文章ごと落とす
		// - それ以外の入れ物（li、見出し等）は中身の候補に任せ、入れ物自体は落とさない。
		//   入れ物の矩形は余白まで含む大きな透明な箱になり、当たり判定が暴れるため。
		const filteredElements: HTMLElement[] = wholeElements.filter((parent) => {
			const hasTargetChild: boolean = wholeElements.some((child) => parent !== child && parent.contains(child));
			if (!hasTargetChild) return true;
			if (isInteractiveElement(parent)) return true;
			return hasDirectTextContent(parent);
		});

		const selectedElements = new Set(filteredElements);
		const grouped = [...filteredElements]
			.sort((a, b) => getElementDepth(a) - getElementDepth(b))
			.filter((element) => {
				let ancestor = element.parentElement;
				while (ancestor) {
					if (selectedElements.has(ancestor)) {
						return false;
					}
					ancestor = ancestor.parentElement;
				}
				return true;
			});

		if (grouped.length <= MAX_PHYSICS_BOXES) return grouped;
		// 密集したページでも物理が破綻しないよう、大きいものから上限まで残す
		const kept = new Set(
			[...grouped]
				.sort((a, b) => {
					const rectA = a.getBoundingClientRect();
					const rectB = b.getBoundingClientRect();
					return rectB.width * rectB.height - rectA.width * rectA.height;
				})
				.slice(0, MAX_PHYSICS_BOXES),
		);
		return grouped.filter((element) => kept.has(element));
	};

	const syncElementTransform = (box: PhysicsBox): void => {
		const x: number = box.body.position.x - box.w / 2;
		const y: number = box.body.position.y - box.h / 2;
		box.element.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${box.body.angle}rad)`;
	};

	const cleanupElement = (element: HTMLElement): void => {
		const cleanup = (element as GravityElementWithCleanup).__gravityCleanup__;
		cleanup?.();
		delete (element as GravityElementWithCleanup).__gravityCleanup__;
	};

	const restoreElementStyles = (element: HTMLElement): void => {
		const snapshot = originalStyles.get(element);
		if (!snapshot) {
			cleanupElement(element);
			return;
		}

		element.style.position = snapshot.position;
		element.style.left = snapshot.left;
		element.style.top = snapshot.top;
		element.style.margin = snapshot.margin;
		element.style.width = snapshot.width;
		element.style.height = snapshot.height;
		element.style.zIndex = snapshot.zIndex;
		element.style.boxSizing = snapshot.boxSizing;
		element.style.touchAction = snapshot.touchAction;
		element.style.transition = snapshot.transition;
		element.style.willChange = snapshot.willChange;
		element.style.transform = snapshot.transform;
		element.removeAttribute("data-gravity-active");

		cleanupElement(element);
		originalStyles.delete(element);
	};

	const removeBox = (element: HTMLElement): void => {
		const box = boxByElement.get(element);
		if (!box) return;

		if (mouseConstraint.body === box.body) {
			mouseConstraint.constraint.bodyB = null;
		}

		World.remove(world, box.body);
		box.placeholder.remove();
		boxByElement.delete(element);

		const index = boxes.indexOf(box);
		if (index >= 0) {
			boxes.splice(index, 1);
		}

		restoreElementStyles(element);
	};

	const getSpawnX = (centerX: number, widthPx: number): number => {
		const minX = widthPx / 2;
		const maxX = Math.max(minX, window.innerWidth - widthPx / 2);
		return Math.min(Math.max(centerX, minX), maxX);
	};

	const addBox = (element: HTMLElement, spawnFromTop: boolean): void => {
		if (boxByElement.has(element)) return;

		const physicsRect = getPhysicsRect(element);
		const w: number = physicsRect.width;
		const h: number = physicsRect.height;
		const x: number = physicsRect.left + w / 2;
		const y: number = physicsRect.top + h / 2;

		const body: Matter.Body = Bodies.rectangle(x, y, w, h, {
			restitution: 0.35,
			friction: 0.6,
			frictionAir: 0.012,
			density: 0.001,
			chamfer: { radius: Math.min(8, w / 4, h / 4) },
		});

		// 要素をfixedにすると元の場所が空き、下のコンテンツが繰り上がって
		// 画面内へ入り込んでくる。同じ大きさの不可視の場所取りを置いて防ぐ。
		const computed = window.getComputedStyle(element);
		const elementRect = element.getBoundingClientRect();
		const placeholder = document.createElement(element.tagName === "LI" ? "li" : computed.display === "inline" ? "span" : "div");
		placeholder.setAttribute("aria-hidden", "true");
		placeholder.setAttribute("data-gravity-placeholder", "");
		if (computed.position === "fixed" || computed.position === "absolute") {
			placeholder.style.display = "none";
		} else {
			placeholder.style.display = computed.display === "inline" ? "inline-block" : computed.display;
			placeholder.style.width = `${elementRect.width}px`;
			placeholder.style.height = `${elementRect.height}px`;
			placeholder.style.marginTop = computed.marginTop;
			placeholder.style.marginRight = computed.marginRight;
			placeholder.style.marginBottom = computed.marginBottom;
			placeholder.style.marginLeft = computed.marginLeft;
			placeholder.style.boxSizing = "border-box";
			placeholder.style.flexShrink = "0";
			placeholder.style.alignSelf = computed.alignSelf;
			placeholder.style.order = computed.order;
			placeholder.style.gridColumn = computed.gridColumn;
			placeholder.style.gridRow = computed.gridRow;
			placeholder.style.visibility = "hidden";
			placeholder.style.pointerEvents = "none";
		}
		element.parentElement?.insertBefore(placeholder, element);

		originalStyles.set(element, {
			position: element.style.position,
			left: element.style.left,
			top: element.style.top,
			margin: element.style.margin,
			width: element.style.width,
			height: element.style.height,
			zIndex: element.style.zIndex,
			boxSizing: element.style.boxSizing,
			touchAction: element.style.touchAction,
			transition: element.style.transition,
			willChange: element.style.willChange,
			transform: element.style.transform,
		});

		element.style.position = "fixed";
		element.style.left = "0px";
		element.style.top = "0px";
		element.style.margin = "0";
		element.style.width = `${w}px`;
		element.style.height = `${h}px`;
		element.style.zIndex = "1000";
		element.style.boxSizing = "border-box";
		element.style.touchAction = "none";
		element.style.transition = "none";
		element.style.willChange = "transform";
		element.setAttribute("draggable", "false");
		// 落ちた要素だけ触れるようにする（gravity.cssで他はpointer-events: none）。
		// 元の場所に残った透明な入れ物がタップを吸うのを防ぐ。
		element.setAttribute("data-gravity-active", "");

		attachSmartClick(element);

		const box: PhysicsBox = {
			element,
			placeholder,
			body,
			w,
			h,
			spawnX: getSpawnX(x, w),
			offscreenSince: null,
		};

		if (spawnFromTop) {
			Body.setPosition(body, { x: box.spawnX, y: 0 - h / 2 - RESPAWN_TOP_OFFSET });
			Body.setVelocity(body, { x: 0, y: 0 });
			Body.setAngle(body, 0);
			Body.setAngularVelocity(body, 0);
		}

		syncElementTransform(box);
		World.add(world, body);

		boxes.push(box);
		boxByElement.set(element, box);
	};

	// 対象は開始時に画面内に見えていたものだけに固定する。
	// 後から現れた要素（メニュー、モーダル、アコーディオンの中身等）を
	// その都度上から降らせるのが、コンテンツ増加で暴れる主因だった。
	const addInitialBoxes = (elements: HTMLElement[]): void => {
		elements.forEach((element) => addBox(element, false));
	};

	const isNowHidden = (element: HTMLElement): boolean => {
		if (!element.isConnected) return true;
		if (isAriaHidden(element)) return true;
		const style = window.getComputedStyle(element);
		return style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse";
	};

	const pruneHiddenBoxes = (): void => {
		Array.from(boxByElement.keys()).forEach((element) => {
			if (isNowHidden(element)) removeBox(element);
		});
	};

	const schedulePrune = (): void => {
		if (syncFrameId != null) return;
		syncFrameId = window.requestAnimationFrame(() => {
			syncFrameId = null;
			pruneHiddenBoxes();
		});
	};

	const respawnBox = (box: PhysicsBox): void => {
		Body.setPosition(box.body, { x: getSpawnX(box.spawnX, box.w), y: 0 - box.h / 2 - RESPAWN_TOP_OFFSET });
		Body.setVelocity(box.body, { x: 0, y: 0 });
		Body.setAngle(box.body, 0);
		Body.setAngularVelocity(box.body, 0);
		box.offscreenSince = null;
		syncElementTransform(box);
	};

	const isOutsideActiveBounds = (box: PhysicsBox): boolean => {
		if (mouseConstraint.body === box.body) return false;

		const left = box.body.position.x - box.w / 2;
		const right = box.body.position.x + box.w / 2;
		const top = box.body.position.y - box.h / 2;
		const bottom = box.body.position.y + box.h / 2;

		return right < 0 - wallThick || left > width + wallThick || bottom < 0 - ceilingHeight || top > height + wallThick;
	};

	try {
		// gravity.cssは落ちた要素以外をpointer-events: noneにするため、
		// 対象の収集（pointer-eventsも見る）が終わってから当てる
		const initialElements = getTargetElements();
		addStyle(gravityStyles, "gravity-selection-lock");
		addInitialBoxes(initialElements);
	} catch (e) {
		detachMouseListeners();
		removeStyle("gravity-selection-lock");
		document.documentElement.style.overflow = scrollSnapshot.htmlOverflow;
		document.body.style.overflow = scrollSnapshot.bodyOverflow;
		document.documentElement.style.overscrollBehavior = scrollSnapshot.overscrollBehavior;
		console.error("Invalid CSS selector provided:", e);
		return;
	}

	// --- ループ処理 ---
	const runner: Matter.Runner = Runner.create();
	let frameId: number | null = null;
	let paused = false;
	let stopped = false;

	const renderLoop = (): void => {
		Runner.tick(runner, engine, 1000 / 60);

		boxes.forEach((box) => {
			if (!box.element.isConnected || !document.contains(box.element)) {
				removeBox(box.element);
				return;
			}

			// 重なり合った箱の反発で速度が跳ね上がると画面外まで吹き飛ぶため上限を付ける
			const speed = box.body.speed;
			if (speed > 28) {
				const scale = 28 / speed;
				Body.setVelocity(box.body, { x: box.body.velocity.x * scale, y: box.body.velocity.y * scale });
			}
			if (Math.abs(box.body.angularVelocity) > 0.35) {
				Body.setAngularVelocity(box.body, Math.sign(box.body.angularVelocity) * 0.35);
			}

			if (isOutsideActiveBounds(box)) {
				if (box.offscreenSince == null) {
					box.offscreenSince = performance.now();
				} else if (performance.now() - box.offscreenSince >= RESPAWN_DELAY_MS) {
					respawnBox(box);
				}
			} else {
				box.offscreenSince = null;
			}

			syncElementTransform(box);
		});

		frameId = requestAnimationFrame(renderLoop);
	};
	frameId = requestAnimationFrame(renderLoop);

	// サイドバーメニューやモーダルが開いている間は物理を止めてそちらを
	// 操作できるようにし、閉じたら再開する。以前はモーダルを開くと重力自体を
	// 終了していたため、落ちた要素が一斉に元の場所へ戻り、閉じても再開しなかった。
	// あわせて終了時のスクロール復元がモーダル側のスクロールロックを上書きし、
	// 閉じた後にbodyのoverflow: hiddenだけが残っていた。
	// 一時停止の理由はメニューとモーダルで別々に持ち、両方閉じてから再開する。
	let menuOpen = false;
	let modalOpen = false;
	const syncPausedState = (): void => {
		if (stopped) return;
		if (menuOpen) {
			document.documentElement.setAttribute("data-gravity-menu-open", "");
		} else {
			document.documentElement.removeAttribute("data-gravity-menu-open");
		}
		if (modalOpen) {
			document.documentElement.setAttribute("data-gravity-modal-open", "");
		} else {
			document.documentElement.removeAttribute("data-gravity-modal-open");
		}
		const shouldPause = menuOpen || modalOpen;
		if (shouldPause === paused) return;
		paused = shouldPause;
		if (paused) {
			if (frameId != null) {
				cancelAnimationFrame(frameId);
				frameId = null;
			}
			detachMouseListeners();
		} else {
			attachMouseListeners();
			if (frameId == null) {
				frameId = requestAnimationFrame(renderLoop);
			}
		}
	};
	// メニューの開閉はチェックボックスの状態そのもので判定する。
	// 以前は「aria-hiddenが外れたfixed要素」を覆いとみなして重力自体を
	// 終了していたが、ページ遷移直後にヘッダー側の初期化が覆いラベルの
	// aria-hiddenをfalseへ書き換えるため、遷移先で誤って終了していた。
	const syncMenuState = (): void => {
		const toggle = document.getElementById("mobile-menu-toggle") as HTMLInputElement | null;
		menuOpen = toggle?.checked === true;
		syncPausedState();
	};
	// モーダルの開閉はdialogのopen状態そのもので判定する。
	// 閉じるボタン・Escape・backdropのどれで閉じてもopenが外れるため、
	// 閉じ方ごとに分岐しなくてよい。
	const syncModalState = (): void => {
		modalOpen = document.querySelector("dialog[open]") !== null;
		syncPausedState();
	};
	const handleMenuToggleChange = (event: Event): void => {
		if (event.target instanceof HTMLElement && event.target.id === "mobile-menu-toggle") {
			syncMenuState();
		}
	};
	document.addEventListener("change", handleMenuToggleChange, true);
	// closeイベントはバブルしないため、捕捉フェーズで拾う。
	// open属性の変化でも同期するので、こちらは取りこぼし防止。
	const handleDialogClose = (event: Event): void => {
		if (event.target instanceof HTMLDialogElement) {
			syncModalState();
		}
	};
	document.addEventListener("close", handleDialogClose, true);

	mutationObserver = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			const target = mutation.target;
			if (!(target instanceof HTMLElement)) continue;
			if (target instanceof HTMLDialogElement) {
				syncModalState();
			}
			// 閉じるボタン・Escape・リンク経由の閉じ方はchangeイベントを出さないため、
			// メニュー本体のaria-hidden変化でも開閉を同期する。
			if (target.id === "mobile-nav" && mutation.attributeName === "aria-hidden") {
				syncMenuState();
			}
		}
		schedulePrune();
	});
	mutationObserver.observe(document.body, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["class", "hidden", "open", "aria-hidden", "inert"],
	});
	// メニューやモーダルを開いたまま遷移してきた場合など、
	// 開始時点で開いていれば止めておく
	syncMenuState();
	syncModalState();

	// 画面回転やリサイズで壁が古い寸法のまま残ると、要素が画面外へ抜けたり
	// 見えない壁にぶつかったりするため、壁を作り直して箱を画面内へ戻す。
	let resizeFrameId: number | null = null;
	const handleResize = (): void => {
		if (resizeFrameId != null) return;
		resizeFrameId = window.requestAnimationFrame(() => {
			resizeFrameId = null;
			width = window.innerWidth;
			height = window.innerHeight;
			buildWalls();
			boxes.forEach((box) => {
				const x = Math.min(Math.max(box.body.position.x, box.w / 2), Math.max(box.w / 2, width - box.w / 2));
				const y = Math.min(box.body.position.y, height - box.h / 2);
				if (x !== box.body.position.x || y !== box.body.position.y) {
					Body.setPosition(box.body, { x, y });
					Body.setVelocity(box.body, { x: 0, y: 0 });
				}
				box.spawnX = getSpawnX(box.spawnX, box.w);
				syncElementTransform(box);
			});
		});
	};
	window.addEventListener("resize", handleResize);
	window.addEventListener("orientationchange", handleResize);

	activeCleanup = () => {
		stopped = true;
		document.removeEventListener("change", handleMenuToggleChange, true);
		document.removeEventListener("close", handleDialogClose, true);
		document.documentElement.removeAttribute("data-gravity-menu-open");
		document.documentElement.removeAttribute("data-gravity-modal-open");
		detachMouseListeners();
		if (syncFrameId != null) {
			cancelAnimationFrame(syncFrameId);
			syncFrameId = null;
		}
		if (frameId != null) {
			cancelAnimationFrame(frameId);
			frameId = null;
		}

		if (resizeFrameId != null) {
			cancelAnimationFrame(resizeFrameId);
			resizeFrameId = null;
		}
		window.removeEventListener("resize", handleResize);
		window.removeEventListener("orientationchange", handleResize);
		mutationObserver?.disconnect();
		mutationObserver = null;
		Runner.stop(runner);
		Array.from(boxByElement.keys()).forEach((element) => removeBox(element));
		World.remove(world, mouseConstraint);
		Composite.clear(world, false);
		Engine.clear(engine);
		removeStyle("gravity-selection-lock");
		document.documentElement.style.overflow = scrollSnapshot.htmlOverflow;
		document.body.style.overflow = scrollSnapshot.bodyOverflow;
		document.documentElement.style.overscrollBehavior = scrollSnapshot.overscrollBehavior;

		activeCleanup = null;
	};
}

/**
 * 物理エンジンを停止し、全要素を元の状態に復元する
 */
export function stopPhysicsEngine(): void {
	activeCleanup?.();
}
