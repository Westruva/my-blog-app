import { describe, expect, it } from "vitest";

import {
	emptyState,
	errorMessage,
	errorState,
	escapeAttribute,
	escapeHtml,
	formatDate,
	getRoute,
	normalizeApiUrl,
	truncate,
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
		expect(escapeHtml(null)).toBe("null");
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
		expect(normalizeApiUrl("HTTPS://api.test/api", fallback)).toBe(
			"HTTPS://api.test/api",
		);
	});

	it("adds https:// when the scheme is missing", () => {
		expect(normalizeApiUrl("api.test/api", fallback)).toBe(
			"https://api.test/api",
		);
	});
});

describe("formatDate", () => {
	it("shows Unpublished when there is no date", () => {
		expect(formatDate(null)).toBe("Unpublished");
	});

	it("formats a date as 'Mon D, YYYY'", () => {
		// Built from local time parts so the result does not depend on the time zone
		const value = new Date(2026, 2, 15, 12).toISOString();
		expect(formatDate(value)).toBe("Mar 15, 2026");
	});
});

describe("truncate", () => {
	it("keeps short text unchanged", () => {
		expect(truncate("short", 10)).toBe("short");
		expect(truncate("exactly10!", 10)).toBe("exactly10!");
	});

	it("cuts long text, trims trailing space and adds an ellipsis", () => {
		expect(truncate("hello wonderful world", 6)).toBe("hello…");
		expect(truncate("abcdefghij", 5)).toBe("abcde…");
	});
});

describe("getRoute", () => {
	it("treats an empty hash and #/ as the home page", () => {
		expect(getRoute("")).toEqual({ name: "home" });
		expect(getRoute("#/")).toEqual({ name: "home" });
	});

	it("recognises the account page", () => {
		expect(getRoute("#account")).toEqual({ name: "account" });
	});

	it("reads the post slug and decodes it", () => {
		expect(getRoute("#post/my-first-note")).toEqual({
			name: "post",
			slug: "my-first-note",
		});
		expect(getRoute("#post/caf%C3%A9%20notes")).toEqual({
			name: "post",
			slug: "café notes",
		});
	});

	it("falls back to home for unknown hashes", () => {
		expect(getRoute("#nope")).toEqual({ name: "home" });
		expect(getRoute("#account/extra")).toEqual({ name: "home" });
	});
});

describe("emptyState and errorState", () => {
	it("emptyState includes the title and message", () => {
		const html = emptyState("Nothing here", "Come back later");
		expect(html).toContain("<h3>Nothing here</h3>");
		expect(html).toContain("<p>Come back later</p>");
	});

	it("errorState escapes the message so server text cannot inject HTML", () => {
		const html = errorState("<img src=x onerror=alert(1)>");
		expect(html).not.toContain("<img");
		expect(html).toContain("&lt;img");
	});

	it("errorState swaps the generic server error for a friendlier one", () => {
		const html = errorState("Internal server error");
		expect(html).not.toContain("Internal server error");
		expect(html).toContain("temporarily unavailable");
	});
});

describe("errorMessage", () => {
	it("reads the message from Error objects and stringifies anything else", () => {
		expect(errorMessage(new Error("boom"))).toBe("boom");
		expect(errorMessage("plain")).toBe("plain");
		expect(errorMessage(404)).toBe("404");
	});
});
