/**
 * Required environment variables. There are deliberately NO fallbacks: a
 * shared default JWT secret lets anyone forge tokens, and a default sender
 * address would send mail as a real person. See backend/.env.example.
 */
export const REQUIRED_ENV: Record<string, string> = {
  JWT_SECRET: 'JWT signing secret (a long random value of your own)',
  MAIL_FROM_ADDRESS: 'sender address for outgoing mail (for local Mailpit e.g. no-reply@bms.local)',
};

export class MissingEnvError extends Error {
  constructor(names: string[]) {
    super(
      `Missing required environment variable(s): ${names.join(', ')}. ` +
        names.map((n) => `${n} = ${REQUIRED_ENV[n] ?? 'required'}`).join('; ') +
        '. Copy backend/.env.example to backend/.env, set them, and start with `npm run start:local` (or export them in your shell).',
    );
    this.name = 'MissingEnvError';
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new MissingEnvError([name]);
  return value;
}

/** Throws one clear error listing every missing required variable. */
export function assertRequiredEnv(): void {
  const missing = Object.keys(REQUIRED_ENV).filter((n) => !process.env[n]?.trim());
  if (missing.length) throw new MissingEnvError(missing);
}

export const jwtSecret = () => requireEnv('JWT_SECRET');
export const mailFromAddress = () => requireEnv('MAIL_FROM_ADDRESS');
