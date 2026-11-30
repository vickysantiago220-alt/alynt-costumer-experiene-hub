export class ServiceNotFoundError extends Error {
  constructor(resource = "Resource") { super(`${resource} not found`); this.name = "ServiceNotFoundError"; }
}

export class ServiceConflictError extends Error {
  constructor(message: string) { super(message); this.name = "ServiceConflictError"; }
}
