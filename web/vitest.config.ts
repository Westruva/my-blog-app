import { defineConfig } from "vitest/config";

// jsdom gives the tests a fake browser (document, window, localStorage)
export default defineConfig({
	test: {
		environment: "jsdom",
		include: ["src/**/*.test.ts"],
	},
});
