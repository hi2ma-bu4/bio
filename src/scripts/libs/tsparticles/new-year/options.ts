import { MoveDirection, OutMode, type Engine, type ISourceOptions } from "@tsparticles/engine";

/**
 * 新年プリセットのオプションを初期化する
 * 紅白の紙吹雪と金粉が舞う
 * @param engine - tsparticlesエンジン
 * @returns 新年プリセットのオプション
 */
export function initOptions(engine: Engine): ISourceOptions {
	return {
		detectRetina: true,
		fpsLimit: 60,
		autoPlay: true,
		particles: {
			number: {
				value: 180,
				density: {
					enable: true,
					width: 1920,
					height: 1080,
				},
			},
			color: {
				value: ["#e60012", "#ffffff", "#f5c542", "#ffd700"],
			},
			shape: {
				type: ["square", "circle"],
			},
			size: {
				value: { min: 2, max: 7 },
			},
			opacity: {
				value: { min: 0.4, max: 0.9 },
			},
			move: {
				enable: true,
				speed: { min: 1, max: 3 },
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
				speed: { min: 10, max: 25 },
				darken: {
					enable: true,
					value: 20,
				},
			},
			wobble: {
				enable: true,
				distance: 25,
				speed: { min: 5, max: 12 },
			},
			tilt: {
				enable: true,
				direction: "random",
				value: { min: 0, max: 360 },
				animation: { enable: true, speed: 12 },
			},
		},
	};
}
