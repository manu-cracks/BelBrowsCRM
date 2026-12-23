import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "bell-pro-system",
		compatibilityDate: "2025-05-05",
		compatibilityFlags: [
			"nodejs_compat",
			"global_fetch_strictly_public",
		],
		entrypoint: ".open-next/worker.js",
		observability: {
			enabled: true,
		},
		env: {
			DB: bindings.d1({
				name: "bell-pro-db",
				id: "42a48a7c-7124-474e-bfbd-9285cc34379e",
			}),
			BELL_PRO_KV: bindings.kv({
				id: "bae5be08dac74bfdb9729031b9355b28",
			}),
			MEDIA: bindings.r2({
				name: "bell-pro-media",
			}),
			ASSETS: bindings.assets(),
		},
	},
});
