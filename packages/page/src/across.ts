// Text between the script inside YouTube's page and the one beside it. Neither reaches the other's things.

export function tell(what: string, detail: unknown = null): void {
  document.dispatchEvent(new CustomEvent(`sway-${what}`, { detail: JSON.stringify(detail) }));
}

export function hear<Detail>(what: string, then: (detail: Detail) => void): void {
  document.addEventListener(`sway-${what}`, (event) => then(JSON.parse((event as CustomEvent<string>).detail) as Detail));
}
