// Test-only values for the environment variables the backend now requires
// (no fallbacks in source). Never used outside `node --test`; real values
// belong in an ignored backend/.env. Existing values are respected.
process.env.JWT_SECRET ||= 'test-only-jwt-secret-not-for-any-real-environment';
process.env.MAIL_FROM_ADDRESS ||= 'no-reply@test.local';
// Tests never send real email: MailService uses an in-memory transport, so
// nothing reaches SMTP/Mailpit (127.0.0.1:1025). Forced, not defaulted.
process.env.MAIL_TRANSPORT = 'test';
