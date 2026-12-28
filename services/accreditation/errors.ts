export class AccreditationError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 404 | 409 | 422 = 422,
  ) {
    super(message);
    this.name = "AccreditationError";
  }
}
