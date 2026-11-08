/** Expected dataset failure; its message is safe to display to the developer. */
export class DatasetError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
