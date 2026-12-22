/** Tells whether YouTube is dark now, and again whenever that changes. */
export function followTheme(tell: (dark: boolean) => void): void {
  const page = document.documentElement;
  const report = () => tell(page.hasAttribute('dark'));
  report();
  new MutationObserver(report).observe(page, { attributes: true, attributeFilter: ['dark'] });
}
