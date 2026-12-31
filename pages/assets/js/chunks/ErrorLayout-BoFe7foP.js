import { d as createAstro, c as createComponent, a as renderTemplate, eo as renderScript, r as renderComponent, ep as renderSlot, b as addAttribute, eq as renderHead, m as maybeRenderHead, er as $$SEO } from './vendor-DeANq0nK.js';
import 'piccolore';
import { A as AUTHOR, S as SITE_TITLE, a as SITE_DESCRIPTION, $ as $$Footer, b as $$Header, G as GTAG_ID, B as BASE_DIR } from './Header-BfiZKM7z.js';
/* empty css                 */

var __freeze = Object.freeze;
var __defProp = Object.defineProperty;
var __template = (cooked, raw) => __freeze(__defProp(cooked, "raw", { value: __freeze(cooked.slice()) }));
var _a;
const $$Astro = createAstro("https://hi2ma-bu4.github.io/");
const $$ErrorLayout = createComponent(($$result, $$props, $$slots) => {
  const Astro2 = $$result.createAstro($$Astro, $$props, $$slots);
  Astro2.self = $$ErrorLayout;
  const linkArr = [{ rel: "icon", href: `${BASE_DIR}favicon.svg`, type: "image/svg+xml" }];
  const metaArr = [
    { name: "viewport", content: "width=device-width, initial-scale=1.0" },
    { name: "format-detection", content: "telephone=no, address=no, email=no" },
    { name: "author", content: AUTHOR },
    { name: "generator", content: Astro2.generator },
    { name: "application-name", content: SITE_TITLE },
    { name: "apple-mobile-web-app-title", content: SITE_TITLE },
    { name: "mobile-web-app-capable", content: "yes" },
    { name: "apple-mobile-web-app-capable", content: "yes" },
    { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
    { name: "apple-mobile-web-app-title", content: SITE_TITLE }
  ];
  const { title, description = SITE_DESCRIPTION } = Astro2.props;
  return renderTemplate(_a || (_a = __template(['<html lang="ja" data-overlayscrollbars-initialize> <head>', "", '<link rel="dns-prefetch" href="//www.googletagmanager.com"><script async', '><\/script><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="preload" as="style" fetchpriority="high" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Noto+Sans+JP:wght@400;700&display=swap"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Noto+Sans+JP:wght@400;700&display=swap">', `<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Noto+Sans+JP:wght@400;700&display=swap" media="print" onload="this.media='all'"></noscript>`, '</head> <body class="min-h-screen flex flex-col w-full" data-overlayscrollbars-initialize> <!-- Google Tag Manager (noscript) --> <noscript><iframe', ' height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript> <!-- End Google Tag Manager (noscript) --> ', ' <main class="grow w-full max-w-5xl mx-auto px-4 py-8 md:px-8" role="main"> ', " </main> ", " ", " ", " </body> </html>"])), renderComponent($$result, "SEO", $$SEO, { "charset": "UTF-8", "title": title, "titleDefault": "Page", "titleTemplate": `%s | ${SITE_TITLE}`, "description": description, "noindex": true, "nofollow": true, "extend": {
    link: linkArr,
    meta: metaArr
  } }), renderScript($$result, "/home/runner/work/bio/bio/src/layouts/ErrorLayout.astro?astro&type=script&index=0&lang.ts"), addAttribute(`${BASE_DIR}assets/js/static/auto-gtag.js`, "src"), maybeRenderHead(), renderHead(), addAttribute(`https://www.googletagmanager.com/ns.html?id=${GTAG_ID}`, "src"), renderComponent($$result, "Header", $$Header, {}), renderSlot($$result, $$slots["default"]), renderComponent($$result, "Footer", $$Footer, {}), renderScript($$result, "/home/runner/work/bio/bio/src/layouts/ErrorLayout.astro?astro&type=script&index=1&lang.ts"), renderScript($$result, "/home/runner/work/bio/bio/src/layouts/ErrorLayout.astro?astro&type=script&index=2&lang.ts"));
}, "/home/runner/work/bio/bio/src/layouts/ErrorLayout.astro", void 0);

export { $$ErrorLayout as $ };
//# sourceMappingURL=ErrorLayout-BoFe7foP.js.map
