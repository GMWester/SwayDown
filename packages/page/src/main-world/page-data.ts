// Changes the data YouTube sends its page before the page sees it.

/**
 * The page reads its data in two ways, and which one it takes for what may change. With `concerns`, only
 * texts for which that is true are looked at, where there is a text to ask.
 */
export function changeData(change: (answer: unknown) => void, concerns: (text: string) => boolean = () => true): void {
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
    apply(target, self, given) {
      const answer: unknown = Reflect.apply(target, self, given);
      return typeof given[0] !== 'string' || concerns(given[0]) ? changed(answer) : answer;
    },
  });
  Response.prototype.json = new Proxy(Response.prototype.json, {
    apply: (target, self, given) => (Reflect.apply(target, self, given) as Promise<unknown>).then(changed),
  });
}
