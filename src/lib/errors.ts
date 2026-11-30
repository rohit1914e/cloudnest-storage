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

/**
 * For pages: turns "missing or not shared with you" into Next.js's 404 page (status 404)
 * instead of an unhandled error (status 500). Other errors still surface.
 */
export async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (isAppError(error) && (error.status === 404 || error.status === 403)) {
      const { notFound: nextNotFound } = await import("next/navigation");
      nextNotFound();
    }
    throw error;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
