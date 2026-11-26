import type { UserRole } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

import { config } from "../config.js";

// What we store inside the token (sub = user id)
export interface AuthPayload {
	sub: string;
	email: string;
	role: UserRole;
}

// Adds request.auth, which requireAuth fills in
declare global {
	namespace Express {
		interface Request {
			auth?: AuthPayload;
		}
	}
}

export function createAccessToken(user: {
	id: string;
	email: string;
	role: UserRole;
}) {
	return jwt.sign(
		{
			sub: user.id,
			email: user.email,
			role: user.role,
		},
		config.jwtSecret,
		{ expiresIn: "1d" },
	);
}

// jwt.verify can return a string or any object, so check the shape before trusting it
function isAuthPayload(value: unknown): value is AuthPayload {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const { sub, email, role } = value as Record<string, unknown>;
	return (
		typeof sub === "string" &&
		typeof email === "string" &&
		(role === "ADMIN" || role === "EDITOR")
	);
}

export function requireAuth(
	request: Request,
	response: Response,
	next: NextFunction,
) {
	const authorization = request.headers.authorization;
	const token = authorization?.startsWith("Bearer ")
		? authorization.slice("Bearer ".length)
		: null;

	if (!token) {
		return response.status(401).json({ error: "Authentication required" });
	}

	try {
		const payload = jwt.verify(token, config.jwtSecret);
		if (!isAuthPayload(payload)) {
			return response.status(401).json({ error: "Invalid or expired token" });
		}
		request.auth = payload;
		return next();
	} catch {
		return response.status(401).json({ error: "Invalid or expired token" });
	}
}

// For handlers behind requireAuth: gives a non-optional payload
export function getAuth(request: Request): AuthPayload {
	if (!request.auth) {
		throw new Error("getAuth called on a route without requireAuth");
	}
	return request.auth;
}
