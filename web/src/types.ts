// Shapes of the data the backend API returns (see backend/prisma/schema.prisma)
export type UserRole = "ADMIN" | "EDITOR";
export type PostStatus = "DRAFT" | "PUBLISHED";

export interface User {
	id: string;
	email: string;
	name: string;
	role: UserRole;
}

export interface Post {
	id: string;
	title: string;
	slug: string;
	excerpt: string | null;
	content: string;
	coverImage: string | null;
	status: PostStatus;
	publishedAt: string | null;
	updatedAt: string;
	author?: { id: string; name: string };
}

export interface Pagination {
	page: number;
	limit: number;
	total: number;
	totalPages: number;
}

export interface PostListResponse {
	posts: Post[];
	pagination: Pagination;
}

export interface AuthResponse {
	token: string;
	user: User;
}

export interface ApiOptions {
	method?: string;
	body?: unknown;
}

export type Route =
	| { name: "home" }
	| { name: "post"; slug: string }
	| { name: "account" };
