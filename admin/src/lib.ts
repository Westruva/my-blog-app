// Pure helper functions (no DOM access), kept separate so they can be unit tested.

export function normalizeApiUrl(value: string | undefined, fallback: string) {
	if (!value || value.includes("your-backend-url.com")) return fallback;
	return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

export function firstName(name: string) {
	return name.split(" ")[0];
}

export function formatDate(value: string | Date) {
	return new Intl.DateTimeFormat("en", {
		month: "short",
		day: "numeric",
		year: "numeric",
	}).format(new Date(value));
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

export function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}
