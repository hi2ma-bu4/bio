import { MoveDirection, OutMode, StartValueType, type Engine, type ISourceOptions } from "@tsparticles/engine";
import { SVGs } from "./svgs";

/**
 * 新年プリセットのオプションを初期化する
 * 紅白＋金の紙片がひらひら落ち、その間を金粉が瞬きながら漂う。
 * 紙片と金粉は大きさ・速さ・回り方が違うため、グループを分けて調整する。
 * @param engine - tsparticlesエンジン
 * @returns 新年プリセットのオプション
 */
export function initOptions(engine: Engine): ISourceOptions {
	const imageSetting = SVGs.map((svg) => ({
		src: "data:image/svg+xml;utf8," + encodeURIComponent(svg),
		width: 24,
		height: 18,
	}));

	return {
		detectRetina: true,
		fpsLimit: 60,
		autoPlay: true,
		pauseOnBlur: true,
		pauseOnOutsideViewport: true,
		particles: {
			// tsparticles はグループの生成数を全体の number.value で頭打ちにするため、
			// 紙片180＋金粉120の合計をここに置かないと1つも生成されない。
			// density はグループ側で効かせるので、全体側では有効化しない
			// （有効化するとグループ外のパーティクルが追加されてしまう）。
			number: {
				value: 300,
			},
			groups: {
				// 紙片: 大きめでゆっくり、回転と揺れで裏表が見える
				confetti: {
					number: {
						value: 180,
						// グループの number は正規化されず生のまま密度計算に渡るため、
						// limit が無いと limit.value の参照で例外になる。0 は上限なし
						limit: {
							value: 0,
						},
						density: {
							enable: true,
							width: 1920,
							height: 1080,
						},
					},
					shape: {
						type: "image",
						options: {
							image: imageSetting,
						},
					},
					size: {
						value: { min: 5, max: 11 },
					},
					opacity: {
						value: { min: 0.55, max: 0.95 },
					},
					move: {
						enable: true,
						speed: { min: 0.8, max: 1.8 },
						direction: MoveDirection.bottom,
						straight: false,
						outModes: {
							default: OutMode.out,
							top: OutMode.none,
						},
						gravity: {
							enable: false,
						},
					},
					roll: {
						enable: true,
						mode: "both",
						speed: { min: 8, max: 20 },
						darken: {
							enable: true,
							value: 18,
						},
					},
					wobble: {
						enable: true,
						distance: 22,
						speed: { min: 4, max: 9 },
					},
					tilt: {
						enable: true,
						direction: "random",
						value: { min: 0, max: 360 },
						animation: { enable: true, speed: 9 },
					},
				},
				// 金粉: 小さな点が瞬きながら漂う。紙片より速く落とさない
				goldDust: {
					number: {
						value: 120,
						limit: {
							value: 0,
						},
						density: {
							enable: true,
							width: 1920,
							height: 1080,
						},
					},
					color: {
						value: ["#d4af37", "#f5c542", "#b8860b"],
					},
					shape: {
						type: "circle",
					},
					size: {
						value: { min: 1, max: 3 },
					},
					opacity: {
						value: { min: 0.25, max: 0.85 },
						animation: {
							enable: true,
							speed: 0.6,
							sync: false,
							startValue: StartValueType.random,
						},
					},
					move: {
						enable: true,
						speed: { min: 0.4, max: 1.1 },
						direction: MoveDirection.bottom,
						straight: false,
						outModes: {
							default: OutMode.out,
							top: OutMode.none,
						},
						gravity: {
							enable: false,
						},
					},
					wobble: {
						enable: true,
						distance: 14,
						speed: { min: 3, max: 7 },
					},
				},
			},
		},
		interactivity: {
			events: {
				resize: { enable: true },
			},
		},
	};
}
