// DOM tests for the public web client. Each test loads the real main.ts in jsdom
// (a fake browser) with a fake fetch, so no backend or network is needed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Pagination, Post } from "./types";

type Handler = (call: {
	method: string;
	path: string;
	body: unknown;
	headers: Record<string, string>;
}) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;

interface Call {
	method: string;
	path: string;
	body: unknown;
	headers: Record<string, string>;
}

let calls: Call[] = [];
const listeners: [string, EventListenerOrEventListenerObject][] = [];

function makePost(overrides: Partial<Post> = {}): Post {
	return {
		id: "p1",
		title: "First note",
		slug: "first-note",
		excerpt: "A short excerpt",
		content: "Body text of the first note.",
		coverImage: null,
		status: "PUBLISHED",
		publishedAt: new Date(2026, 2, 15, 12).toISOString(),
		updatedAt: new Date(2026, 2, 15, 12).toISOString(),
		author: { id: "u1", name: "Ada Lovelace" },
		...overrides,
	};
}

function makePagination(overrides: Partial<Pagination> = {}): Pagination {
	return { page: 1, limit: 9, total: 1, totalPages: 1, ...overrides };
}

// Replaces fetch with a function that records every call and answers with `handler`
function stubApi(handler: Handler) {
	calls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit = {}) => {
			const path = String(url).replace("http://localhost:4000/api", "");
			const call: Call = {
				method: init.method ?? "GET",
				path,
				body: init.body ? JSON.parse(String(init.body)) : undefined,
				headers: (init.headers ?? {}) as Record<string, string>,
			};
			calls.push(call);
			const result = await handler(call);
			return new Response(JSON.stringify(result.body), {
				status: result.status ?? 200,
			});
		}),
	);
}

// Loads a fresh copy of main.ts, starting on the given URL hash
async function openApp(hash = "") {
	document.body.innerHTML = '<div id="app"></div>';
	// replaceState changes the hash without firing a hashchange event
	window.history.replaceState(null, "", `/${hash}`);
	vi.resetModules();
	await import("./main");
	window.dispatchEvent(new Event("DOMContentLoaded"));
}

const $ = <T extends Element = HTMLElement>(selector: string) =>
	document.querySelector<T>(selector);
const text = (selector: string) => $(selector)?.textContent ?? "";

function submit(form: HTMLFormElement, values: Record<string, string>) {
	for (const [name, value] of Object.entries(values)) {
		const input = form.elements.namedItem(name) as HTMLInputElement;
		input.value = value;
	}
	form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

beforeEach(() => {
	localStorage.clear();
	// main.ts adds window listeners; remember them so each test can remove its own
	const original = window.addEventListener.bind(window);
	vi.spyOn(window, "addEventListener").mockImplementation(
		(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
			listeners.push([type, listener]);
			original(type, listener, options);
		},
	);
});

afterEach(() => {
	for (const [type, listener] of listeners) {
		window.removeEventListener(type, listener);
	}
	listeners.length = 0;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("home page", () => {
	it("lists published posts with title, author, date and excerpt", async () => {
		stubApi(() => ({
			body: {
				posts: [
					makePost(),
					makePost({ id: "p2", title: "Second note", slug: "second-note" }),
				],
				pagination: makePagination({ total: 2 }),
			},
		}));
		await openApp();

		await vi.waitFor(() => expect(document.querySelectorAll(".post-card")).toHaveLength(2));
		const first = $(".post-card") as HTMLAnchorElement;
		expect(first.querySelector("h3")?.textContent).toBe("First note");
		expect(first.textContent).toContain("Ada Lovelace");
		expect(first.textContent).toContain("Mar 15, 2026");
		expect(first.textContent).toContain("A short excerpt");
		expect(first.querySelector(".post-number")?.textContent).toBe("01");
		expect(first.getAttribute("href")).toBe("#post/first-note");
		expect(text("#post-count")).toBe("2 notes");
		expect(text(".hero h1")).toContain("Thoughts worth keeping close");
	});

	it("asks the API for page 1 with 9 posts", async () => {
		stubApi(() => ({ body: { posts: [], pagination: makePagination({ total: 0 }) } }));
		await openApp();
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]?.method).toBe("GET");
		expect(calls[0]?.path).toBe("/posts?page=1&limit=9");
	});

	it("shows a friendly empty state when there are no posts", async () => {
		stubApi(() => ({ body: { posts: [], pagination: makePagination({ total: 0 }) } }));
		await openApp();
		await vi.waitFor(() => expect(text("#post-grid")).toContain("No published notes yet"));
		expect(text("#post-count")).toBe("0 notes");
	});

	it("uses the singular for exactly one note", async () => {
		stubApi(() => ({ body: { posts: [makePost()], pagination: makePagination() } }));
		await openApp();
		await vi.waitFor(() => expect(text("#post-count")).toBe("1 note"));
	});

	it("falls back to a shortened copy of the content when there is no excerpt", async () => {
		const content = "word ".repeat(60).trim();
		stubApi(() => ({
			body: { posts: [makePost({ excerpt: null, content })], pagination: makePagination() },
		}));
		await openApp();
		await vi.waitFor(() => expect($(".post-card")).not.toBeNull());
		const copy = $(".post-card-copy > p:not(.post-meta)")?.textContent ?? "";
		expect(copy.endsWith("…")).toBe(true);
		expect(copy.length).toBeLessThanOrEqual(141);
	});

	it("shows the friendly message when the server reports an internal error", async () => {
		stubApi(() => ({ status: 500, body: { error: "Internal server error" } }));
		await openApp();
		await vi.waitFor(() => expect($(".empty-state.error")).not.toBeNull());
		expect(text(".empty-state.error")).toContain("temporarily unavailable");
		expect(text("#post-grid")).not.toContain("Internal server error");
	});

	it("shows the error when the network fails", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
		await openApp();
		await vi.waitFor(() => expect(text(".empty-state.error")).toContain("Failed to fetch"));
	});

	it("never turns post text into HTML (XSS)", async () => {
		stubApi(() => ({
			body: {
				posts: [
					makePost({
						title: '<img src=x onerror="window.hacked=1">',
						excerpt: "<script>window.hacked=1</script>",
						coverImage: 'x" onmouseover="window.hacked=1',
						author: { id: "u", name: "<b>Eve</b>" },
					}),
				],
				pagination: makePagination(),
			},
		}));
		await openApp();
		await vi.waitFor(() => expect($(".post-card")).not.toBeNull());

		const card = $(".post-card") as HTMLElement;
		expect(card.querySelector("img")).toBeNull();
		expect(card.querySelector("script")).toBeNull();
		expect(card.querySelector("b")).toBeNull();
		expect(card.querySelector("h3")?.textContent).toBe('<img src=x onerror="window.hacked=1">');
		// The cover image URL must stay inside the style attribute
		expect(card.querySelector(".post-card-image")?.getAttributeNames().sort()).toEqual(["class", "style"]);
	});

	describe("search", () => {
		it("sends the search term and goes back to page 1", async () => {
			stubApi(({ path }) => ({
				body: path.includes("search=")
					? { posts: [makePost({ title: "Match" })], pagination: makePagination() }
					: { posts: [makePost(), makePost({ id: "p2", slug: "s2" })], pagination: makePagination({ total: 2 }) },
			}));
			await openApp();
			await vi.waitFor(() => expect(document.querySelectorAll(".post-card")).toHaveLength(2));

			submit($("#journal-search") as HTMLFormElement, { search: "  typescript  " });

			await vi.waitFor(() => expect(document.querySelectorAll(".post-card")).toHaveLength(1));
			expect(calls.at(-1)?.path).toBe("/posts?page=1&limit=9&search=typescript");
			expect(text(".post-card h3")).toBe("Match");
			// The search box keeps the term the visitor typed
			expect(($("#journal-search input") as HTMLInputElement).value).toBe("typescript");
		});

		it("starts again from page 1 when searching from a later page", async () => {
			stubApi(({ path }) => {
				const page = Number(new URLSearchParams(path.split("?")[1]).get("page"));
				return {
					body: {
						posts: [makePost({ title: `Result on page ${page}` })],
						pagination: makePagination({ page, total: 20, totalPages: 3 }),
					},
				};
			});
			await openApp();
			await vi.waitFor(() => expect(text(".pagination")).toContain("Page 1 of 3"));
			Array.from(document.querySelectorAll<HTMLButtonElement>(".pagination button"))[1]?.click();
			await vi.waitFor(() => expect(text(".pagination")).toContain("Page 2 of 3"));

			submit($("#journal-search") as HTMLFormElement, { search: "notes" });

			await vi.waitFor(() => expect(text(".pagination")).toContain("Page 1 of 3"));
			expect(calls.at(-1)?.path).toBe("/posts?page=1&limit=9&search=notes");
		});
	});

	describe("pagination", () => {
		it("hides the controls when there is only one page", async () => {
			stubApi(() => ({ body: { posts: [makePost()], pagination: makePagination() } }));
			await openApp();
			await vi.waitFor(() => expect($(".post-card")).not.toBeNull());
			expect($(".pagination")).toBeNull();
		});

		it("moves between pages and disables the buttons at the ends", async () => {
			stubApi(({ path }) => {
				const page = Number(new URLSearchParams(path.split("?")[1]).get("page"));
				return {
					body: {
						posts: [makePost({ title: `Note on page ${page}` })],
						pagination: makePagination({ page, total: 20, totalPages: 3 }),
					},
				};
			});
			await openApp();
			await vi.waitFor(() => expect(text(".pagination")).toContain("Page 1 of 3"));
			const [newer, older] = Array.from(document.querySelectorAll<HTMLButtonElement>(".pagination button"));
			expect(newer?.disabled).toBe(true);
			expect(older?.disabled).toBe(false);

			older?.click();
			await vi.waitFor(() => expect(text(".pagination")).toContain("Page 2 of 3"));
			expect(calls.at(-1)?.path).toBe("/posts?page=2&limit=9");
			expect(text(".post-card h3")).toBe("Note on page 2");

			Array.from(document.querySelectorAll<HTMLButtonElement>(".pagination button"))[1]?.click();
			await vi.waitFor(() => expect(text(".pagination")).toContain("Page 3 of 3"));
			expect(Array.from(document.querySelectorAll<HTMLButtonElement>(".pagination button"))[1]?.disabled).toBe(true);
		});
	});
});

describe("post page", () => {
	const article = makePost({
		title: "Deep dive",
		content: "First paragraph.\n\nSecond line one\nSecond line two\n\n\n  \n\nThird paragraph.",
	});

	it("loads the post by slug and renders title, author and paragraphs", async () => {
		stubApi(() => ({ body: { post: article } }));
		await openApp("#post/deep-dive");

		await vi.waitFor(() => expect($(".article")).not.toBeNull());
		expect(calls[0]?.path).toBe("/posts/deep-dive");
		expect(text(".article h1")).toBe("Deep dive");
		expect(text(".article .eyebrow")).toContain("Ada Lovelace");
		const paragraphs = document.querySelectorAll(".article-body p");
		expect(paragraphs).toHaveLength(3);
		// A single line break inside a paragraph becomes <br>
		expect(paragraphs[1]?.innerHTML).toBe("Second line one<br>Second line two");
	});

	it("encodes unusual slugs in the request", async () => {
		stubApi(() => ({ body: { post: article } }));
		await openApp("#post/caf%C3%A9%20notes");
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]?.path).toBe("/posts/caf%C3%A9%20notes");
	});

	it("escapes HTML inside the post content", async () => {
		stubApi(() => ({
			body: { post: makePost({ content: "Hello <script>window.hacked=1</script> <b>bold</b>" }) },
		}));
		await openApp("#post/x");
		await vi.waitFor(() => expect($(".article-body")).not.toBeNull());
		expect($(".article-body script")).toBeNull();
		expect($(".article-body b")).toBeNull();
		expect(text(".article-body")).toContain("<script>window.hacked=1</script>");
	});

	it("shows the server's message when the post does not exist", async () => {
		stubApi(() => ({ status: 404, body: { error: "Post not found" } }));
		await openApp("#post/missing");
		await vi.waitFor(() => expect(text(".empty-state.error")).toContain("Post not found"));
	});
});

describe("account page", () => {
	const user = { id: "u1", email: "ada@example.com", name: "Ada", role: "EDITOR" };

	it("shows the sign in form and a Sign in link when signed out", async () => {
		stubApi(() => ({ body: {} }));
		await openApp("#account");
		await vi.waitFor(() => expect($(".auth-panel")).not.toBeNull());
		expect(text(".nav-link.active")).toBe("Sign in");
		expect($("form[data-auth] input[name=name]")).toBeNull();
	});

	it("shows the account details when a user is stored", async () => {
		localStorage.setItem("margin_token", "tok");
		localStorage.setItem("margin_user", JSON.stringify(user));
		stubApi(() => ({ body: {} }));
		await openApp("#account");
		await vi.waitFor(() => expect($(".account-card")).not.toBeNull());
		expect(text(".account-card strong")).toBe("ada@example.com");
		expect(text(".role-pill")).toBe("EDITOR");
		expect(text(".account-intro h1")).toContain("Ada");
		expect(text(".nav-link.active")).toBe("Account");
	});

	it("treats corrupt stored user data as signed out", async () => {
		localStorage.setItem("margin_user", "{not json");
		stubApi(() => ({ body: {} }));
		await openApp("#account");
		await vi.waitFor(() => expect($(".auth-panel")).not.toBeNull());
	});

	it("switches to the register form with a name field", async () => {
		stubApi(() => ({ body: {} }));
		await openApp("#account");
		await vi.waitFor(() => expect($("[data-tab=register]")).not.toBeNull());
		$("[data-tab=register]")?.click();
		expect($("form[data-auth] input[name=name]")).not.toBeNull();
		expect($("form[data-auth]")?.getAttribute("data-mode")).toBe("register");
		expect($("[data-tab=register]")?.classList.contains("active")).toBe(true);
	});

	it("registers: posts the details, stores the token and user", async () => {
		stubApi(() => ({ status: 201, body: { token: "new-token", user } }));
		await openApp("#account");
		await vi.waitFor(() => expect($("[data-tab=register]")).not.toBeNull());
		$("[data-tab=register]")?.click();

		submit($("form[data-auth]") as HTMLFormElement, {
			name: "Ada",
			email: "ada@example.com",
			password: "password-123",
		});

		await vi.waitFor(() => expect(localStorage.getItem("margin_token")).toBe("new-token"));
		expect(calls.at(-1)).toMatchObject({
			method: "POST",
			path: "/auth/register",
			body: { name: "Ada", email: "ada@example.com", password: "password-123" },
		});
		expect(JSON.parse(localStorage.getItem("margin_user") ?? "null")).toEqual(user);
		expect(window.location.hash).toBe("#account");
	});

	it("signs in with email and password", async () => {
		stubApi(() => ({ body: { token: "login-token", user } }));
		await openApp("#account");
		await vi.waitFor(() => expect($("form[data-auth]")).not.toBeNull());

		submit($("form[data-auth]") as HTMLFormElement, {
			email: "ada@example.com",
			password: "password-123",
		});

		await vi.waitFor(() => expect(localStorage.getItem("margin_token")).toBe("login-token"));
		expect(calls.at(-1)).toMatchObject({
			method: "POST",
			path: "/auth/login",
			body: { email: "ada@example.com", password: "password-123" },
		});
	});

	it("shows the server error and stores nothing when sign in fails", async () => {
		stubApi(() => ({ status: 401, body: { error: "Invalid username/email or password" } }));
		await openApp("#account");
		await vi.waitFor(() => expect($("form[data-auth]")).not.toBeNull());

		submit($("form[data-auth]") as HTMLFormElement, {
			email: "ada@example.com",
			password: "wrong-password",
		});

		await vi.waitFor(() =>
			expect(text("[data-form-error]")).toBe("Invalid username/email or password"),
		);
		expect(localStorage.getItem("margin_token")).toBeNull();
		expect(localStorage.getItem("margin_user")).toBeNull();
	});

	it("signs out: clears the stored login and shows the sign in form", async () => {
		localStorage.setItem("margin_token", "tok");
		localStorage.setItem("margin_user", JSON.stringify(user));
		stubApi(() => ({ body: {} }));
		await openApp("#account");
		await vi.waitFor(() => expect($("[data-logout]")).not.toBeNull());

		$("[data-logout]")?.click();

		await vi.waitFor(() => expect($(".auth-panel")).not.toBeNull());
		expect(localStorage.getItem("margin_token")).toBeNull();
		expect(localStorage.getItem("margin_user")).toBeNull();
		expect(text(".nav-link.active")).toBe("Sign in");
	});

	it("shows the account view right after signing in, without a reload", async () => {
		stubApi(() => ({ body: { token: "login-token", user } }));
		await openApp("#account");
		await vi.waitFor(() => expect($("form[data-auth]")).not.toBeNull());

		submit($("form[data-auth]") as HTMLFormElement, {
			email: "ada@example.com",
			password: "password-123",
		});

		await vi.waitFor(() => expect($(".account-card")).not.toBeNull());
		expect(text(".account-card strong")).toBe("ada@example.com");
		expect($(".auth-panel")).toBeNull();
		expect(text(".nav-link.active")).toBe("Account");
	});

	it("shows the account view right after registering, without a reload", async () => {
		stubApi(() => ({ status: 201, body: { token: "new-token", user } }));
		await openApp("#account");
		await vi.waitFor(() => expect($("[data-tab=register]")).not.toBeNull());
		$("[data-tab=register]")?.click();

		submit($("form[data-auth]") as HTMLFormElement, {
			name: "Ada",
			email: "ada@example.com",
			password: "password-123",
		});

		await vi.waitFor(() => expect($(".account-card")).not.toBeNull());
		expect(text(".account-intro h1")).toContain("Ada");
	});
});

describe("requests", () => {
	it("sends the saved token as a Bearer header", async () => {
		localStorage.setItem("margin_token", "my-token");
		stubApi(() => ({ body: { posts: [], pagination: makePagination({ total: 0 }) } }));
		await openApp();
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]?.headers.Authorization).toBe("Bearer my-token");
	});

	it("sends no Authorization header when signed out", async () => {
		stubApi(() => ({ body: { posts: [], pagination: makePagination({ total: 0 }) } }));
		await openApp();
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]?.headers).not.toHaveProperty("Authorization");
		expect(calls[0]?.headers["Content-Type"]).toBe("application/json");
	});
});
