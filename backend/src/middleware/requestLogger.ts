import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export function requestLogger(
	request: Request,
	response: Response,
	next: NextFunction,
) {
	const requestId = randomUUID();
	const startedAt = Date.now();

	response.setHeader("X-Request-Id", requestId);
	response.on("finish", () => {
		console.log(
			JSON.stringify({
				requestId,
				method: request.method,
				path: request.originalUrl,
				status: response.statusCode,
				durationMs: Date.now() - startedAt,
			}),
		);
	});

	next();
}
