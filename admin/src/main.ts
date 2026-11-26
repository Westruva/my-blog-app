import "./styles.css";
import type {
	ApiOptions,
	AuthResponse,
	Pagination,
	Post,
	PostListResponse,
	User,
} from "./types";

const API_URL = normalizeApiUrl(
	import.meta.env.VITE_API_URL,
	window.location.hostname === "marginjadmin.netlify.app"
		? "https://blog-backend-production-6f66.up.railway.app/api"
		: "http://localhost:4000/api",
);
const WEB_URL =
	import.meta.env.VITE_WEB_URL ||
	(window.location.hostname === "marginjadmin.netlify.app"
		? "https://marginj.netlify.app"
		: "http://localhost:5173");
const app = query("#app");

const state: {
	token: string | null;
	user: User | null;
	posts: Post[];
	pagination: Pagination;
	search: string;
	// null = not editing, {} = a new note, otherwise the note being edited
	editingPost: Partial<Post> | null;
} = {
	token: localStorage.getItem("margin_admin_token"),
	user: readUser(),
	posts: [],
	pagination: { page: 1, limit: 12, total: 0, totalPages: 1 },
	search: "",
	editingPost: null,
};

window.addEventListener("hashchange", render);
window.addEventListener("DOMContentLoaded", render);

async function render() {
	if (window.location.hash === "#editor" && !state.editingPost) {
		state.editingPost = {};
	}
	if (!window.location.hash || window.location.hash === "#/") {
		state.editingPost = null;
	}
	if (!state.token) {
		renderLogin();
		return;
	}

	try {
		if (!state.user) {
			const data = await apiRequest<{ user: User }>("/auth/me");
			state.user = data.user;
			localStorage.setItem("margin_admin_user", JSON.stringify(data.user));
		}
		if (state.user.role !== "ADMIN" && state.user.role !== "EDITOR") {
			throw new Error("This account cannot access the publishing desk");
		}
		await loadPosts();
		renderDashboard();
	} catch (error) {
		const message = errorMessage(error);
		if (message.includes("token") || message.includes("Authentication")) {
			logout();
			return;
		}
		renderDashboard(message);
	}
}

function renderLogin(error = "") {
	app.innerHTML = `<main class="login-page"><div class="login-art"><span class="stamp">MJ</span><p>Margin Journal<br /><small>Publishing desk</small></p></div><section class="login-panel"><p class="kicker">Private workspace</p><h1>Make the<br /><em>next note</em>.</h1><p class="muted">Sign in to write, edit, and publish to the journal.</p><form id="login-form"><label>Email<input name="email" type="email" required autocomplete="email" /></label><label>Password<input name="password" type="password" required autocomplete="current-password" /></label><p class="form-error">${escapeHtml(error)}</p><button class="button button-dark" type="submit">Enter desk <span>↗</span></button></form></section></main>`;
	queryIn(app, "#login-form").addEventListener("submit", handleLogin);
}

function renderDashboard(error = "") {
	const user = state.user;
	if (!user) {
		renderLogin();
		return;
	}
	const editing = state.editingPost;
	app.innerHTML = `<div class="app-shell"><aside class="sidebar"><a class="brand" href="#/"><span></span>margin<span>/</span></a><div class="sidebar-label">Workspace</div><a class="side-link active" href="#/">Overview <b>${state.posts.length}</b></a><a class="side-link" href="#editor">New note <b>+</b></a><div class="sidebar-footer"><div class="avatar">${escapeHtml((user.name || "M").slice(0, 1).toUpperCase())}</div><div><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.role)}</small></div><button class="icon-button" data-logout title="Sign out">↗</button></div></aside><main class="dashboard"><header class="topbar"><div><p class="kicker">${formatDate(new Date())}</p><h2>Good morning, ${escapeHtml(firstName(user.name))}.</h2></div><a class="public-link" href="${escapeAttribute(WEB_URL)}" target="_blank" rel="noreferrer">View journal ↗</a></header>${error ? `<div class="alert">${escapeHtml(error)}</div>` : ""}${editing ? editorView(editing) : overviewView()}</main></div>`;
	queryIn(app, "[data-logout]").addEventListener("click", logout);
	if (editing) {
		queryIn(app, "#post-form").addEventListener("submit", handlePostSave);
		queryIn(app, "[data-cancel]").addEventListener("click", () => {
			state.editingPost = null;
			renderDashboard();
		});
	} else {
		app
			.querySelector("#managed-search")
			?.addEventListener("submit", handleManagedSearch);
		app.querySelectorAll<HTMLElement>("[data-edit]").forEach((button) =>
			button.addEventListener("click", () => {
				state.editingPost =
					state.posts.find((post) => post.id === button.dataset.edit) ?? null;
				renderDashboard();
			}),
		);
		app
			.querySelectorAll<HTMLElement>("[data-delete]")
			.forEach((button) =>
				button.addEventListener("click", () =>
					handleDelete(button.dataset.delete ?? ""),
				),
			);
		app.querySelectorAll<HTMLElement>("[data-managed-page]").forEach((button) =>
			button.addEventListener("click", () => {
				state.pagination.page = Number(button.dataset.managedPage);
				render();
			}),
		);
	}
}

function overviewView() {
	const published = state.posts.filter(
		(post) => post.status === "PUBLISHED",
	).length;
	const drafts = state.posts.length - published;
	return `<section class="stats"><div><span>Total notes</span><strong>${state.pagination.total}</strong></div><div><span>Published</span><strong>${published}</strong></div><div><span>Drafts</span><strong>${drafts}</strong></div></section><section class="content-section"><div class="section-head"><div><p class="kicker">Editorial queue</p><h1>All notes</h1></div><a class="button button-acid" href="#editor">New note <span>+</span></a></div><form class="managed-search" id="managed-search"><input name="search" type="search" placeholder="Search notes" value="${escapeAttribute(state.search)}" /><button type="submit">Search</button></form>${state.posts.length ? `<div class="post-table"><div class="table-head"><span>Title</span><span>Status</span><span>Updated</span><span></span></div>${state.posts.map(managedPostRow).join("")}</div>${managedPagination()}` : `<div class="empty">No notes found.</div>`}</section>`;
}

function handleManagedSearch(event: Event) {
	event.preventDefault();
	state.search = formValue(event.currentTarget as HTMLFormElement, "search");
	state.pagination.page = 1;
	render();
}

function managedPagination() {
	if (state.pagination.totalPages <= 1) return "";
	return `<nav class="managed-pagination"><button data-managed-page="${state.pagination.page - 1}" ${state.pagination.page === 1 ? "disabled" : ""}>← Previous</button><span>Page ${state.pagination.page} of ${state.pagination.totalPages}</span><button data-managed-page="${state.pagination.page + 1}" ${state.pagination.page === state.pagination.totalPages ? "disabled" : ""}>Next →</button></nav>`;
}

function managedPostRow(post: Post) {
	return `<div class="post-row"><div><strong>${escapeHtml(post.title)}</strong><small>/${escapeHtml(post.slug)}</small></div><span class="status status-${post.status.toLowerCase()}">${post.status}</span><span class="date">${formatDate(post.updatedAt)}</span><div class="row-actions"><button data-edit="${escapeAttribute(post.id)}" title="Edit note">Edit</button><button data-delete="${escapeAttribute(post.id)}" title="Delete note">Delete</button></div></div>`;
}

function editorView(post: Partial<Post> = {}) {
	return `<section class="editor-section"><div class="section-head"><div><p class="kicker">${post.id ? "Edit note" : "New note"}</p><h1>${post.id ? "Shape the story" : "Start a new note"}</h1></div><button class="plain-button" data-cancel>← Back to notes</button></div><form id="post-form" class="post-form"><div class="form-main"><label>Title<input name="title" required maxlength="200" value="${escapeAttribute(post.title || "")}" /></label><label>Excerpt<span class="field-help">Optional summary for the journal card</span><textarea name="excerpt" rows="3" maxlength="500">${escapeHtml(post.excerpt || "")}</textarea></label><label>Content<textarea name="content" required rows="15">${escapeHtml(post.content || "")}</textarea></label></div><aside class="form-side"><label>Slug<input name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value="${escapeAttribute(post.slug || "")}" /></label><label>Cover image URL<input name="coverImage" type="url" value="${escapeAttribute(post.coverImage || "")}" /></label><label>Status<select name="status"><option value="DRAFT" ${post.status !== "PUBLISHED" ? "selected" : ""}>Draft</option><option value="PUBLISHED" ${post.status === "PUBLISHED" ? "selected" : ""}>Published</option></select></label><p class="form-error" data-save-error></p><button class="button button-dark" type="submit">${post.id ? "Save changes" : "Create note"}<span>↗</span></button></aside></form></section>`;
}

async function handleLogin(event: Event) {
	event.preventDefault();
	const form = event.currentTarget as HTMLFormElement;
	const error = queryIn(form, ".form-error");
	error.textContent = "";
	try {
		const data = await apiRequest<AuthResponse>("/auth/login", {
			method: "POST",
			body: Object.fromEntries(new FormData(form)),
		});
		state.token = data.token;
		state.user = data.user;
		localStorage.setItem("margin_admin_token", data.token);
		localStorage.setItem("margin_admin_user", JSON.stringify(data.user));
		render();
	} catch (loginError) {
		error.textContent = errorMessage(loginError);
	}
}

async function handlePostSave(event: Event) {
	event.preventDefault();
	const form = event.currentTarget as HTMLFormElement;
	const error = queryIn(form, "[data-save-error]");
	error.textContent = "";
	const body: Record<string, unknown> = Object.fromEntries(new FormData(form));
	body.slug = body.slug || undefined;
	body.excerpt = body.excerpt || null;
	body.coverImage = body.coverImage || null;
	try {
		const path = state.editingPost?.id
			? `/posts/${state.editingPost.id}`
			: "/posts";
		await apiRequest(path, {
			method: state.editingPost?.id ? "PATCH" : "POST",
			body,
		});
		state.editingPost = null;
		window.location.hash = "#/";
		await render();
	} catch (saveError) {
		error.textContent = errorMessage(saveError);
	}
}

async function handleDelete(id: string) {
	if (!window.confirm("Delete this note permanently?")) return;
	try {
		await apiRequest(`/posts/${id}`, { method: "DELETE" });
		await render();
	} catch (error) {
		renderDashboard(errorMessage(error));
	}
}

async function loadPosts() {
	const params = new URLSearchParams({
		page: String(state.pagination.page),
		limit: "12",
	});
	if (state.search) params.set("search", state.search);
	const data = await apiRequest<PostListResponse>(`/posts/manage?${params}`);
	state.posts = data.posts;
	state.pagination = data.pagination;
}

async function apiRequest<T>(
	path: string,
	options: ApiOptions = {},
): Promise<T> {
	const response = await fetch(`${API_URL}${path}`, {
		method: options.method || "GET",
		headers: {
			"Content-Type": "application/json",
			...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
		},
		body: options.body ? JSON.stringify(options.body) : undefined,
	});
	const data = (await response.json().catch(() => ({}))) as T & {
		error?: string;
	};
	if (!response.ok) throw new Error(data.error || "Request failed");
	return data;
}

function logout() {
	state.token = null;
	state.user = null;
	localStorage.removeItem("margin_admin_token");
	localStorage.removeItem("margin_admin_user");
	render();
}
function readUser(): User | null {
	try {
		return JSON.parse(localStorage.getItem("margin_admin_user") ?? "null");
	} catch {
		return null;
	}
}

function normalizeApiUrl(value: string | undefined, fallback: string) {
	if (!value || value.includes("your-backend-url.com")) return fallback;
	return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}
function firstName(name: string) {
	return name.split(" ")[0];
}
function formatDate(value: string | Date) {
	return new Intl.DateTimeFormat("en", {
		month: "short",
		day: "numeric",
		year: "numeric",
	}).format(new Date(value));
}
function escapeHtml(value: unknown) {
	const entities: Record<string, string> = {
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"'": "&#39;",
		'"': "&quot;",
	};
	return String(value).replace(/[&<>'"]/g, (character) => entities[character] ?? character);
}
function escapeAttribute(value: unknown) {
	return escapeHtml(value).replace(/`/g, "&#96;");
}

// --- Small typed helpers ---

// querySelector that throws if the element is missing, so callers get a non-null element
function queryIn<T extends Element = HTMLElement>(
	root: ParentNode,
	selector: string,
): T {
	const element = root.querySelector<T>(selector);
	if (!element) throw new Error(`Missing element: ${selector}`);
	return element;
}

function query<T extends Element = HTMLElement>(selector: string): T {
	return queryIn<T>(document, selector);
}

function formValue(form: HTMLFormElement, name: string) {
	return String(new FormData(form).get(name) ?? "").trim();
}

function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}
