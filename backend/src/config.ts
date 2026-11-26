import "dotenv/config";

const port = Number(process.env.PORT || 4000);

if (!process.env.DATABASE_URL) {
	throw new Error("DATABASE_URL must be set before starting the backend");
}

// Reading into a const lets TypeScript know it is a string (not undefined) after the check
const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret) {
	throw new Error("JWT_SECRET must be set before starting the backend");
}

export const config = {
	port,
	jwtSecret,
};
