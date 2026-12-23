// Changes the data YouTube sends its page before the page sees it.

/** The page reads its data in two ways, and which one it takes for what may change. */
export function changeData(change: (answer: unknown) => void): void {
  const changed = <Answer>(answer: Answer): Answer => {
    try {
      change(answer);
    } catch (error) {
      // Better a page as YouTube has it than one without its data.
      console.error('SwayDown could not change what the page is told', error);
    }
    return answer;
  };
  JSON.parse = new Proxy(JSON.parse, {
    apply: (target, self, given) => changed(Reflect.apply(target, self, given)),
  });
  Response.prototype.json = new Proxy(Response.prototype.json, {
    apply: (target, self, given) => (Reflect.apply(target, self, given) as Promise<unknown>).then(changed),
  });
}
