import { html, pause, phoneTest, shell } from './harness.ts';

const PAGE = `({ inner: innerHeight, visual: [visualViewport.height, visualViewport.offsetTop, visualViewport.pageTop].map(Math.round), scroll: Math.round(scrollY), field: Math.round(document.querySelector('#field').getBoundingClientRect().bottom), active: document.activeElement.id, dpr: devicePixelRatio, resized })`;
const views = async () => (await shell(`dumpsys activity top | grep -E 'MainActivity.onCreate|DecorView|content}|FrameLayout.*(#|V)' | tail -8`)).trim();

for (const [name, viewport] of [['as it is', ''], ['resizes content', ', interactive-widget=resizes-content']] as const) {
  phoneTest(`keyboard, ${name}`, async (phone) => {
    console.log(`MEASURE ${name} before`, JSON.stringify(await phone.page.evaluate(PAGE)), `\n${await views()}`);
    await phone.page.touch('#field');
    for (let i = 0; i < 4; i += 1) {
      await pause(1000);
      console.log(`MEASURE ${name} ${i}`, JSON.stringify(await phone.page.evaluate(PAGE)), (await shell(`dumpsys input_method | grep -oE 'mInputShown=[a-z]*'`)).trim());
    }
    console.log(`${await views()}\n${await shell(`dumpsys window | grep -iE 'InsetsSource .*ime|softInput|sim=' | sort -u | head -12`)}`);
    await shell('input text hello');
    await pause(1500);
    console.log(`MEASURE ${name} typed`, await phone.page.evaluate(`document.querySelector('#field').value`), JSON.stringify(await phone.page.evaluate(PAGE)));
    console.log(`PHOTO ${name.replaceAll(' ', '-')} ${(await phone.photo()).toString('base64')}`);
  }, {
    site: () => html(`<script>let resized = 0; addEventListener('resize', () => resized++);</script><div style="height: 90vh">Above</div><input id="field"><div style="height: 50vh">Below</div>`, `<meta name="viewport" content="width=device-width${viewport}">`),
  });
}
