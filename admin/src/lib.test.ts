import { describe, expect, it } from "vitest";

import {
	errorMessage,
	escapeAttribute,
	escapeHtml,
	firstName,
	formatDate,
	normalizeApiUrl,
} from "./lib";

describe("escapeHtml", () => {
	it("escapes every character that can break out of HTML", () => {
		expect(escapeHtml(`<script>alert("x") & 'y'</script>`)).toBe(
			"&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;",
		);
	});

	it("leaves normal text alone and accepts non-strings", () => {
		expect(escapeHtml("Plain text 123")).toBe("Plain text 123");
		expect(escapeHtml(42)).toBe("42");
		expect(escapeHtml(undefined)).toBe("undefined");
	});
});

describe("escapeAttribute", () => {
	it("also escapes backticks, which can end an attribute in old browsers", () => {
		expect(escapeAttribute("a`b\"c")).toBe("a&#96;b&quot;c");
	});
});

describe("normalizeApiUrl", () => {
	const fallback = "http://localhost:4000/api";

	it("uses the fallback when the value is missing or a placeholder", () => {
		expect(normalizeApiUrl(undefined, fallback)).toBe(fallback);
		expect(normalizeApiUrl("", fallback)).toBe(fallback);
		expect(normalizeApiUrl("https://your-backend-url.com/api", fallback)).toBe(
			fallback,
		);
	});

	it("keeps http and https URLs as they are", () => {
		expect(normalizeApiUrl("http://api.test/api", fallback)).toBe(
			"http://api.test/api",
		);
	});

	it("adds https:// when the scheme is missing", () => {
		expect(normalizeApiUrl("api.test/api", fallback)).toBe(
			"https://api.test/api",
		);
	});
});

describe("firstName", () => {
	it("returns the first word of a name", () => {
		expect(firstName("Ada Lovelace")).toBe("Ada");
		expect(firstName("Madonna")).toBe("Madonna");
	});
});

describe("formatDate", () => {
	it("formats strings and Date objects as 'Mon D, YYYY'", () => {
		// Built from local time parts so the result does not depend on the time zone
		const date = new Date(2026, 10, 26, 12);
		expect(formatDate(date)).toBe("Nov 26, 2026");
		expect(formatDate(date.toISOString())).toBe("Nov 26, 2026");
	});
});

describe("errorMessage", () => {
	it("reads the message from Error objects and stringifies anything else", () => {
		expect(errorMessage(new Error("boom"))).toBe("boom");
		expect(errorMessage("plain")).toBe("plain");
	});
});
