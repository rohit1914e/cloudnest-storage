/** Errors the drive services throw; routes and actions turn them into responses. */
export class AppError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 422 | 429,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Missing, or not visible to this user. Deliberately the same for both. */
export const notFound = (what = "item") => new AppError(404, `That ${what} doesn't exist or isn't shared with you.`);
export const forbidden = (message: string) => new AppError(403, message);
export const conflict = (message: string) => new AppError(409, message);
export const invalid = (message: string) => new AppError(400, message);

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
