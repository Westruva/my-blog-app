// Pure helper functions (no DOM access), kept separate so they can be unit tested.
import type { Route } from "./types";

export function normalizeApiUrl(value: string | undefined, fallback: string) {
	if (!value || value.includes("your-backend-url.com")) return fallback;
	return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

export function formatDate(value: string | null) {
	return value
		? new Intl.DateTimeFormat("en", {
				month: "short",
				day: "numeric",
				year: "numeric",
			}).format(new Date(value))
		: "Unpublished";
}

export function truncate(value: string, length: number) {
	return value.length > length ? `${value.slice(0, length).trim()}…` : value;
}

export function escapeHtml(value: unknown) {
	const entities: Record<string, string> = {
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"'": "&#39;",
		'"': "&quot;",
	};
	return String(value).replace(/[&<>'"]/g, (character) => entities[character] ?? character);
}

export function escapeAttribute(value: unknown) {
	return escapeHtml(value).replace(/`/g, "&#96;");
}

export function emptyState(title: string, message: string) {
	return `<div class="empty-state"><span>✦</span><h3>${title}</h3><p>${message}</p></div>`;
}

export function errorState(message: string) {
	const detail =
		message === "Internal server error"
			? "The journal database is temporarily unavailable. Please try again in a moment."
			: message;
	return `<div class="empty-state error"><span>!</span><h3>We could not load the journal.</h3><p>${escapeHtml(detail)}</p><a class="text-link" href="#/">Try again <span aria-hidden="true">↗</span></a></div>`;
}

export function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

export function getRoute(locationHash: string): Route {
	const hash = locationHash.replace(/^#\/?/, "");
	if (hash.startsWith("post/"))
		return { name: "post", slug: decodeURIComponent(hash.slice(5)) };
	if (hash === "account") return { name: "account" };
	return { name: "home" };
}
