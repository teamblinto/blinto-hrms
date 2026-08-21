/**
 * Configuration validation runs at module load, so the required variables must exist
 * before any test imports `AppModule`. These values are deliberately fake: the unit
 * suite never opens a database connection.
 */
process.env.NODE_ENV = 'test';
process.env.SWAGGER_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';
process.env.COOKIE_SECURE = 'false';
process.env.DB_DATABASE ??= 'blinto_hrms_test';
process.env.JWT_ACCESS_SECRET ??= 'test-secret-value-that-is-long-enough-32';

// Keep argon2 at its cheapest legal settings so password tests stay fast.
process.env.ARGON2_MEMORY_COST ??= '8192';
process.env.ARGON2_TIME_COST ??= '2';
process.env.ARGON2_PARALLELISM ??= '1';

// A fixed, obviously-fake client ID. Set rather than left blank so the Google endpoint is
// exercised as configured -- and overridden rather than defaulted, so a real ID in a
// developer's `.env` cannot change what the suite tests.
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
