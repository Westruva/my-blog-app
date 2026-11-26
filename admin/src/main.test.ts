// DOM tests for the admin publishing desk. Each test loads the real main.ts in
// jsdom (a fake browser) with a fake, stateful API, so no backend is needed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Pagination, Post, User } from "./types";

interface Call {
	method: string;
	path: string;
	body: Record<string, unknown> | undefined;
	headers: Record<string, string>;
}

type Reply = { status?: number; body?: unknown };
type Handler = (call: Call) => Reply | Promise<Reply>;

let calls: Call[] = [];
const listeners: [string, EventListenerOrEventListenerObject][] = [];

const editor: User = { id: "u1", email: "ada@example.com", name: "Ada Lovelace", role: "EDITOR" };

function makePost(overrides: Partial<Post> = {}): Post {
	return {
		id: "p1",
		title: "First note",
		slug: "first-note",
		excerpt: "A short excerpt",
		content: "Body of the first note.",
		coverImage: null,
		status: "PUBLISHED",
		publishedAt: new Date(2026, 2, 15, 12).toISOString(),
		updatedAt: new Date(2026, 2, 16, 12).toISOString(),
		...overrides,
	};
}

// Replaces fetch with a function that records every call and answers with `handler`
function stubApi(handler: Handler) {
	calls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit = {}) => {
			const call: Call = {
				method: init.method ?? "GET",
				path: String(url).replace("http://localhost:4000/api", ""),
				body: init.body ? JSON.parse(String(init.body)) : undefined,
				headers: (init.headers ?? {}) as Record<string, string>,
			};
			calls.push(call);
			const reply = await handler(call);
			const status = reply.status ?? 200;
			// 204 responses must not have a body
			const body = status === 204 ? null : JSON.stringify(reply.body ?? {});
			return new Response(body, { status });
		}),
	);
}

// A small fake backend that keeps posts in memory like the real API would
function fakeBackend(initial: Post[], pageSize = 12) {
	let posts = [...initial];
	let nextId = 100;
	return stubApi(({ method, path, body }) => {
		const [route = "", queryString = ""] = path.split("?");
		const params = new URLSearchParams(queryString);
		if (method === "GET" && route === "/posts/manage") {
			const search = params.get("search")?.toLowerCase() ?? "";
			const page = Number(params.get("page") ?? 1);
			const matching = posts.filter((post) => post.title.toLowerCase().includes(search));
			const pagination: Pagination = {
				page,
				limit: pageSize,
				total: matching.length,
				totalPages: Math.max(1, Math.ceil(matching.length / pageSize)),
			};
			return { body: { posts: matching.slice((page - 1) * pageSize, page * pageSize), pagination } };
		}
		if (method === "POST" && route === "/posts") {
			const post = makePost({ id: `p${nextId++}`, slug: "created", ...(body as Partial<Post>) });
			posts = [post, ...posts];
			return { status: 201, body: { post } };
		}
		const id = route.split("/")[2];
		if (method === "PATCH" && route.startsWith("/posts/")) {
			posts = posts.map((post) => (post.id === id ? { ...post, ...(body as Partial<Post>) } : post));
			return { body: { post: posts.find((post) => post.id === id) } };
		}
		if (method === "DELETE" && route.startsWith("/posts/")) {
			posts = posts.filter((post) => post.id !== id);
			return { status: 204 };
		}
		return { status: 404, body: { error: "Not found" } };
	});
}

function signIn(user: User | null = editor, token = "tok") {
	localStorage.setItem("margin_admin_token", token);
	if (user) localStorage.setItem("margin_admin_user", JSON.stringify(user));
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
const $$ = <T extends Element = HTMLElement>(selector: string) =>
	Array.from(document.querySelectorAll<T>(selector));
const text = (selector: string) => $(selector)?.textContent ?? "";

function submit(form: HTMLFormElement, values: Record<string, string> = {}) {
	for (const [name, value] of Object.entries(values)) {
		(form.elements.namedItem(name) as HTMLInputElement).value = value;
	}
	form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

const rowTitles = () => $$(".post-row strong").map((element) => element.textContent);
const statValues = () => $$(".stats strong").map((element) => element.textContent);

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

afterEach(async () => {
	for (const [type, listener] of listeners) {
		window.removeEventListener(type, listener);
	}
	listeners.length = 0;
	// let any hashchange queued by the test fire while nobody is listening
	await new Promise((resolve) => setTimeout(resolve, 0));
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("signing in", () => {
	it("shows the sign in form when there is no saved login", async () => {
		stubApi(() => ({}));
		await openApp();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());
		expect(calls).toHaveLength(0);
	});

	it("posts the credentials, stores the login and opens the dashboard", async () => {
		fakeBackend([makePost()]);
		stubApi((call) =>
			call.path === "/auth/login"
				? { body: { token: "new-token", user: editor } }
				: { body: { posts: [], pagination: { page: 1, limit: 12, total: 0, totalPages: 1 } } },
		);
		await openApp();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());

		submit($("#login-form") as HTMLFormElement, {
			email: "ada@example.com",
			password: "password-123",
		});

		await vi.waitFor(() => expect($(".dashboard")).not.toBeNull());
		expect(calls[0]).toMatchObject({
			method: "POST",
			path: "/auth/login",
			body: { email: "ada@example.com", password: "password-123" },
		});
		expect(localStorage.getItem("margin_admin_token")).toBe("new-token");
		expect(JSON.parse(localStorage.getItem("margin_admin_user") ?? "null")).toEqual(editor);
		// the new token is used for the next request
		expect(calls[1]?.path).toBe("/posts/manage?page=1&limit=12");
		expect(calls[1]?.headers.Authorization).toBe("Bearer new-token");
	});

	it("shows the server's error and stores nothing when the login is wrong", async () => {
		stubApi(() => ({ status: 401, body: { error: "Invalid username/email or password" } }));
		await openApp();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());

		submit($("#login-form") as HTMLFormElement, { email: "ada@example.com", password: "nope-nope" });

		await vi.waitFor(() => expect(text(".form-error")).toBe("Invalid username/email or password"));
		expect(localStorage.getItem("margin_admin_token")).toBeNull();
		expect($(".dashboard")).toBeNull();
	});

	it("escapes the error text it shows", async () => {
		stubApi(() => ({ status: 400, body: { error: "<img src=x onerror=alert(1)>" } }));
		await openApp();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());
		submit($("#login-form") as HTMLFormElement, { email: "a@b.co", password: "password-123" });
		await vi.waitFor(() => expect(text(".form-error")).toContain("<img"));
		expect($(".form-error img")).toBeNull();
	});
});

describe("restoring a saved login", () => {
	it("loads the dashboard straight away when a token and user are saved", async () => {
		signIn();
		fakeBackend([makePost()]);
		await openApp();
		await vi.waitFor(() => expect(rowTitles()).toEqual(["First note"]));
		expect(calls.map((call) => call.path)).toEqual(["/posts/manage?page=1&limit=12"]);
		expect(calls[0]?.headers.Authorization).toBe("Bearer tok");
	});

	it("fetches the user from /auth/me when only the token is saved", async () => {
		signIn(null, "only-token");
		stubApi(({ path }) =>
			path === "/auth/me"
				? { body: { user: editor } }
				: { body: { posts: [], pagination: { page: 1, limit: 12, total: 0, totalPages: 1 } } },
		);
		await openApp();
		await vi.waitFor(() => expect($(".dashboard")).not.toBeNull());
		expect(calls[0]?.path).toBe("/auth/me");
		expect(calls[0]?.headers.Authorization).toBe("Bearer only-token");
		expect(JSON.parse(localStorage.getItem("margin_admin_user") ?? "null")).toEqual(editor);
	});

	it("fetches the user again when the saved user is corrupt", async () => {
		signIn(null);
		localStorage.setItem("margin_admin_user", "{not json");
		stubApi(({ path }) =>
			path === "/auth/me"
				? { body: { user: editor } }
				: { body: { posts: [], pagination: { page: 1, limit: 12, total: 0, totalPages: 1 } } },
		);
		await openApp();
		await vi.waitFor(() => expect($(".dashboard")).not.toBeNull());
		expect(calls[0]?.path).toBe("/auth/me");
	});

	it("signs out when the server says the token is invalid or expired", async () => {
		signIn();
		stubApi(() => ({ status: 401, body: { error: "Invalid or expired token" } }));
		await openApp();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());
		expect(localStorage.getItem("margin_admin_token")).toBeNull();
		expect(localStorage.getItem("margin_admin_user")).toBeNull();
	});

	it("signs out when the server says authentication is required", async () => {
		signIn();
		stubApi(() => ({ status: 401, body: { error: "Authentication required" } }));
		await openApp();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());
		expect(localStorage.getItem("margin_admin_token")).toBeNull();
	});

	it("stays signed in and shows an alert for other server errors", async () => {
		signIn();
		stubApi(() => ({ status: 500, body: { error: "Internal server error" } }));
		await openApp();
		await vi.waitFor(() => expect(text(".alert")).toBe("Internal server error"));
		expect(localStorage.getItem("margin_admin_token")).toBe("tok");
		expect($(".dashboard")).not.toBeNull();
	});

	it("refuses accounts that are neither admin nor editor", async () => {
		signIn({ ...editor, role: "READER" as unknown as User["role"] });
		stubApi(() => ({}));
		await openApp();
		await vi.waitFor(() => expect(text(".alert")).toBe("This account cannot access the publishing desk"));
		// no post data was requested for that account
		expect(calls).toHaveLength(0);
	});
});

describe("dashboard", () => {
	it("greets the user and shows their name and role", async () => {
		signIn();
		fakeBackend([makePost()]);
		await openApp();
		await vi.waitFor(() => expect($(".dashboard")).not.toBeNull());
		expect(text(".topbar h2")).toBe("Good morning, Ada.");
		expect(text(".sidebar-footer strong")).toBe("Ada Lovelace");
		expect(text(".sidebar-footer small")).toBe("EDITOR");
		expect(text(".avatar")).toBe("A");
		expect($<HTMLAnchorElement>(".public-link")?.getAttribute("href")).toBe("http://localhost:5173");
	});

	it("lists the notes with slug, status and updated date", async () => {
		signIn();
		fakeBackend([
			makePost(),
			makePost({ id: "p2", title: "Draft note", slug: "draft-note", status: "DRAFT" }),
		]);
		await openApp();
		await vi.waitFor(() => expect(rowTitles()).toEqual(["First note", "Draft note"]));
		const [published, draft] = $$(".post-row");
		expect(published?.textContent).toContain("/first-note");
		expect(published?.querySelector(".status-published")?.textContent).toBe("PUBLISHED");
		expect(draft?.querySelector(".status-draft")?.textContent).toBe("DRAFT");
		expect(published?.querySelector(".date")?.textContent).toBe("Mar 16, 2026");
	});

	it("shows total, published and draft counts", async () => {
		signIn();
		fakeBackend([
			makePost({ id: "a" }),
			makePost({ id: "b", status: "DRAFT" }),
			makePost({ id: "c" }),
		]);
		await openApp();
		await vi.waitFor(() => expect(statValues()).toEqual(["3", "2", "1"]));
		expect(text(".side-link.active b")).toBe("3");
	});

	it("shows a message when there are no notes", async () => {
		signIn();
		fakeBackend([]);
		await openApp();
		await vi.waitFor(() => expect(text(".empty")).toBe("No notes found."));
		expect($(".post-table")).toBeNull();
	});

	it("never turns note, user or error text into HTML (XSS)", async () => {
		signIn({ ...editor, name: "<b>Eve</b> Smith" });
		fakeBackend([makePost({ title: '<img src=x onerror="window.hacked=1">', slug: "<i>slug</i>" })]);
		await openApp();
		await vi.waitFor(() => expect($(".post-row")).not.toBeNull());
		expect($(".post-row img")).toBeNull();
		expect($(".post-row i")).toBeNull();
		expect($(".dashboard b, .sidebar b:not(:only-child)")).toBeNull();
		expect(rowTitles()[0]).toBe('<img src=x onerror="window.hacked=1">');
		expect(text(".sidebar-footer strong")).toBe("<b>Eve</b> Smith");
	});

	it("signs out from the sidebar", async () => {
		signIn();
		fakeBackend([makePost()]);
		await openApp();
		await vi.waitFor(() => expect($("[data-logout]")).not.toBeNull());
		$("[data-logout]")?.click();
		await vi.waitFor(() => expect($("#login-form")).not.toBeNull());
		expect(localStorage.getItem("margin_admin_token")).toBeNull();
		expect(localStorage.getItem("margin_admin_user")).toBeNull();
	});
});

describe("search and pagination", () => {
	const many = Array.from({ length: 30 }, (_, index) =>
		makePost({ id: `p${index}`, title: `Note ${String(index).padStart(2, "0")}`, slug: `note-${index}` }),
	);

	it("searches by term and keeps the term in the box", async () => {
		signIn();
		fakeBackend([makePost({ title: "Alpha" }), makePost({ id: "p2", title: "Beta" })]);
		await openApp();
		await vi.waitFor(() => expect(rowTitles()).toEqual(["Alpha", "Beta"]));

		submit($("#managed-search") as HTMLFormElement, { search: "  alp " });

		await vi.waitFor(() => expect(rowTitles()).toEqual(["Alpha"]));
		expect(calls.at(-1)?.path).toBe("/posts/manage?page=1&limit=12&search=alp");
		expect($<HTMLInputElement>("#managed-search input")?.value).toBe("alp");
	});

	it("hides the page controls when everything fits on one page", async () => {
		signIn();
		fakeBackend([makePost()]);
		await openApp();
		await vi.waitFor(() => expect($(".post-row")).not.toBeNull());
		expect($(".managed-pagination")).toBeNull();
	});

	it("moves between pages and disables the buttons at the ends", async () => {
		signIn();
		fakeBackend(many);
		await openApp();
		await vi.waitFor(() => expect(text(".managed-pagination")).toContain("Page 1 of 3"));
		const buttons = () => $$<HTMLButtonElement>(".managed-pagination button");
		expect(buttons()[0]?.disabled).toBe(true);
		expect(rowTitles()).toHaveLength(12);

		buttons()[1]?.click();
		await vi.waitFor(() => expect(text(".managed-pagination")).toContain("Page 2 of 3"));
		expect(calls.at(-1)?.path).toBe("/posts/manage?page=2&limit=12");
		expect(rowTitles()[0]).toBe("Note 12");

		buttons()[1]?.click();
		await vi.waitFor(() => expect(text(".managed-pagination")).toContain("Page 3 of 3"));
		expect(buttons()[1]?.disabled).toBe(true);
		expect(rowTitles()).toHaveLength(6);
	});

	it("starts again from page 1 when searching from a later page", async () => {
		signIn();
		fakeBackend(many);
		await openApp();
		await vi.waitFor(() => expect(text(".managed-pagination")).toContain("Page 1 of 3"));
		$$<HTMLButtonElement>(".managed-pagination button")[1]?.click();
		await vi.waitFor(() => expect(text(".managed-pagination")).toContain("Page 2 of 3"));

		submit($("#managed-search") as HTMLFormElement, { search: "note" });

		await vi.waitFor(() => expect(text(".managed-pagination")).toContain("Page 1 of 3"));
		expect(calls.at(-1)?.path).toBe("/posts/manage?page=1&limit=12&search=note");
	});
});

describe("creating a note", () => {
	it("opens an empty editor from the #editor link", async () => {
		signIn();
		fakeBackend([]);
		await openApp("#editor");
		await vi.waitFor(() => expect($("#post-form")).not.toBeNull());
		expect(text(".editor-section .kicker")).toBe("New note");
		expect($<HTMLInputElement>("input[name=title]")?.value).toBe("");
		expect($<HTMLSelectElement>("select[name=status]")?.value).toBe("DRAFT");
		expect(text("#post-form button[type=submit]")).toContain("Create note");
	});

	it("posts the note, then shows it in the list", async () => {
		signIn();
		fakeBackend([]);
		await openApp("#editor");
		await vi.waitFor(() => expect($("#post-form")).not.toBeNull());

		submit($("#post-form") as HTMLFormElement, {
			title: "Brand new",
			content: "Some content",
			status: "PUBLISHED",
		});

		await vi.waitFor(() => expect(rowTitles()).toEqual(["Brand new"]));
		const create = calls.find((call) => call.method === "POST");
		expect(create?.path).toBe("/posts");
		// empty optional fields are sent as null, an empty slug is left out
		expect(create?.body).toEqual({
			title: "Brand new",
			content: "Some content",
			status: "PUBLISHED",
			excerpt: null,
			coverImage: null,
		});
		expect(create?.headers.Authorization).toBe("Bearer tok");
		expect($("#post-form")).toBeNull();
	});

	it("sends the slug, excerpt and cover image when they are filled in", async () => {
		signIn();
		fakeBackend([]);
		await openApp("#editor");
		await vi.waitFor(() => expect($("#post-form")).not.toBeNull());

		submit($("#post-form") as HTMLFormElement, {
			title: "Full note",
			slug: "full-note",
			excerpt: "Summary",
			content: "Body",
			coverImage: "https://example.com/cover.jpg",
			status: "DRAFT",
		});

		await vi.waitFor(() => expect(calls.some((call) => call.method === "POST")).toBe(true));
		expect(calls.find((call) => call.method === "POST")?.body).toEqual({
			title: "Full note",
			slug: "full-note",
			excerpt: "Summary",
			content: "Body",
			coverImage: "https://example.com/cover.jpg",
			status: "DRAFT",
		});
	});

	it("shows the server's error and stays on the form when saving fails", async () => {
		signIn();
		stubApi(({ method }) =>
			method === "POST"
				? { status: 400, body: { error: "Invalid post data" } }
				: { body: { posts: [], pagination: { page: 1, limit: 12, total: 0, totalPages: 1 } } },
		);
		await openApp("#editor");
		await vi.waitFor(() => expect($("#post-form")).not.toBeNull());

		submit($("#post-form") as HTMLFormElement, { title: "x", content: "y" });

		await vi.waitFor(() => expect(text("[data-save-error]")).toBe("Invalid post data"));
		expect($("#post-form")).not.toBeNull();
	});

	it("goes back to the list when you cancel", async () => {
		signIn();
		fakeBackend([makePost()]);
		await openApp("#editor");
		await vi.waitFor(() => expect($("[data-cancel]")).not.toBeNull());
		$("[data-cancel]")?.click();
		await vi.waitFor(() => expect($("#post-form")).toBeNull());
		expect(text(".section-head h1")).toBe("All notes");
	});
});

describe("editing a note", () => {
	const note = makePost({
		id: "p7",
		title: "Old title",
		slug: "old-title",
		excerpt: "Old excerpt",
		content: "Old content",
		coverImage: "https://example.com/old.jpg",
		status: "DRAFT",
	});

	async function openEditor() {
		signIn();
		fakeBackend([note]);
		await openApp();
		await vi.waitFor(() => expect($("[data-edit]")).not.toBeNull());
		$("[data-edit]")?.click();
		await vi.waitFor(() => expect($("#post-form")).not.toBeNull());
	}

	it("fills the form with the note's current values", async () => {
		await openEditor();
		expect(text(".editor-section .kicker")).toBe("Edit note");
		expect($<HTMLInputElement>("input[name=title]")?.value).toBe("Old title");
		expect($<HTMLTextAreaElement>("textarea[name=excerpt]")?.value).toBe("Old excerpt");
		expect($<HTMLTextAreaElement>("textarea[name=content]")?.value).toBe("Old content");
		expect($<HTMLInputElement>("input[name=slug]")?.value).toBe("old-title");
		expect($<HTMLInputElement>("input[name=coverImage]")?.value).toBe("https://example.com/old.jpg");
		expect($<HTMLSelectElement>("select[name=status]")?.value).toBe("DRAFT");
		expect(text("#post-form button[type=submit]")).toContain("Save changes");
	});

	it("sends a PATCH to the note's id and shows the new title", async () => {
		await openEditor();

		submit($("#post-form") as HTMLFormElement, { title: "New title", status: "PUBLISHED" });

		await vi.waitFor(() => expect(rowTitles()).toEqual(["New title"]));
		const update = calls.find((call) => call.method === "PATCH");
		expect(update?.path).toBe("/posts/p7");
		expect(update?.body).toMatchObject({
			title: "New title",
			status: "PUBLISHED",
			slug: "old-title",
			content: "Old content",
		});
		expect($(".status-published")).not.toBeNull();
	});

	it("clears optional fields by sending null", async () => {
		await openEditor();
		submit($("#post-form") as HTMLFormElement, { excerpt: "", coverImage: "" });
		await vi.waitFor(() => expect(calls.some((call) => call.method === "PATCH")).toBe(true));
		expect(calls.find((call) => call.method === "PATCH")?.body).toMatchObject({
			excerpt: null,
			coverImage: null,
		});
	});

	it("escapes note text placed back into the form", async () => {
		signIn();
		fakeBackend([makePost({ id: "x", title: '"><script>window.hacked=1</script>', content: "</textarea><b>hi</b>" })]);
		await openApp();
		await vi.waitFor(() => expect($("[data-edit]")).not.toBeNull());
		$("[data-edit]")?.click();
		await vi.waitFor(() => expect($("#post-form")).not.toBeNull());
		expect($("#post-form script")).toBeNull();
		expect($("#post-form b")).toBeNull();
		expect($<HTMLInputElement>("input[name=title]")?.value).toBe('"><script>window.hacked=1</script>');
		expect($<HTMLTextAreaElement>("textarea[name=content]")?.value).toBe("</textarea><b>hi</b>");
	});
});

describe("deleting a note", () => {
	it("asks for confirmation and does nothing when you decline", async () => {
		signIn();
		fakeBackend([makePost()]);
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		await openApp();
		await vi.waitFor(() => expect($("[data-delete]")).not.toBeNull());

		$("[data-delete]")?.click();

		expect(confirm).toHaveBeenCalledWith("Delete this note permanently?");
		expect(calls.some((call) => call.method === "DELETE")).toBe(false);
		expect(rowTitles()).toEqual(["First note"]);
	});

	it("deletes the note after you confirm and refreshes the list", async () => {
		signIn();
		fakeBackend([makePost({ id: "p1" }), makePost({ id: "p2", title: "Second note" })]);
		vi.spyOn(window, "confirm").mockReturnValue(true);
		await openApp();
		await vi.waitFor(() => expect(rowTitles()).toEqual(["First note", "Second note"]));

		$$("[data-delete]")[0]?.click();

		await vi.waitFor(() => expect(rowTitles()).toEqual(["Second note"]));
		const remove = calls.find((call) => call.method === "DELETE");
		expect(remove?.path).toBe("/posts/p1");
		expect(remove?.headers.Authorization).toBe("Bearer tok");
	});

	it("shows the error and keeps the note when the delete fails", async () => {
		signIn();
		stubApi(({ method }) =>
			method === "DELETE"
				? { status: 404, body: { error: "Post not found" } }
				: { body: { posts: [makePost()], pagination: { page: 1, limit: 12, total: 1, totalPages: 1 } } },
		);
		vi.spyOn(window, "confirm").mockReturnValue(true);
		await openApp();
		await vi.waitFor(() => expect($("[data-delete]")).not.toBeNull());

		$("[data-delete]")?.click();

		await vi.waitFor(() => expect(text(".alert")).toBe("Post not found"));
		expect(rowTitles()).toEqual(["First note"]);
	});
});
