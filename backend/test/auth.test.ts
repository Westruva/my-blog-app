import assert from "node:assert/strict";
import { test } from "node:test";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

import { type AuthPayload, createAccessToken, requireAuth } from "../src/lib/auth.js";
import { config } from "../src/config.js";

const user = {
	id: "user_123",
	email: "writer@example.com",
	role: "ADMIN" as const,
};

// A minimal stand-in for the Express response; only status() and json() are used
function responseDouble() {
	const double = {
		statusCode: null as number | null,
		body: null as unknown,
		status(code: number) {
			double.statusCode = code;
			return double;
		},
		json(body: unknown) {
			double.body = body;
			return double;
		},
	};
	return double;
}

// The double only has the fields requireAuth touches, so cast it to the Express type
function asResponse(double: ReturnType<typeof responseDouble>) {
	return double as unknown as Response;
}

function asRequest(request: { headers: Record<string, string>; auth?: AuthPayload }) {
	return request as unknown as Request;
}

test("createAccessToken includes the user identity and role", () => {
	const token = createAccessToken(user);
	const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;

	assert.equal(payload.sub, user.id);
	assert.equal(payload.email, user.email);
	assert.equal(payload.role, user.role);
});

test("requireAuth accepts a valid bearer token", () => {
	const token = createAccessToken(user);
	const request: { headers: Record<string, string>; auth?: AuthPayload } = {
		headers: { authorization: `Bearer ${token}` },
	};
	const response = responseDouble();
	let nextCalled = false;

	requireAuth(asRequest(request), asResponse(response), (() => {
		nextCalled = true;
	}) as NextFunction);

	assert.equal(nextCalled, true);
	assert.equal(request.auth?.sub, user.id);
	assert.equal(response.statusCode, null);
});

test("requireAuth rejects a missing bearer token", () => {
	const response = responseDouble();
	let nextCalled = false;

	requireAuth(asRequest({ headers: {} }), asResponse(response), (() => {
		nextCalled = true;
	}) as NextFunction);

	assert.equal(nextCalled, false);
	assert.equal(response.statusCode, 401);
	assert.deepEqual(response.body, { error: "Authentication required" });
});

test("requireAuth rejects an invalid bearer token", () => {
	const response = responseDouble();
	let nextCalled = false;

	requireAuth(
		asRequest({ headers: { authorization: "Bearer definitely-not-a-token" } }),
		asResponse(response),
		(() => {
			nextCalled = true;
		}) as NextFunction,
	);

	assert.equal(nextCalled, false);
	assert.equal(response.statusCode, 401);
	assert.deepEqual(response.body, { error: "Invalid or expired token" });
});
