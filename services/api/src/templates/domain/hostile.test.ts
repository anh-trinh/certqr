import { expect, test } from "vitest";
import { sanitise } from "./sanitise.ts";

// Anything here would run, load or navigate. No case needs any of it.
const ACTIVE =
  /<(script|iframe|object|embed|link|base|form|foreignobject|use|image|animate|set|math)\b|\son[a-z]+\s*=|javascript:|vbscript:|file:|https?:|data:text|svg\+xml|@import|@font-face|image-set|srcdoc|srcset|http-equiv|\\/i;

const EVIL = "https://evil.example.test";

test.each([
  ["a script", "<script>alert(1)</script>"],
  ["an upper case script", `<SCRIPT SRC=${EVIL}/x.js></SCRIPT>`],
  ["a split script tag", "<scr<script>ipt>alert(1)</script>"],
  ["an unclosed script", "<script>alert(1)"],
  ["an error handler", "<img src=x onerror=alert(1)>"],
  ["handlers in any case", '<div onclick="a()" OnLoad="b()">x</div>'],
  ["a javascript link", '<a href="javascript:alert(1)">x</a>'],
  ["a javascript image", '<img src="javascript:alert(1)">'],
  ["an encoded scheme", '<img src="&#106;avascript:alert(1)">'],
  ["a named entity colon", '<img src="data&colon;text/html,x">'],
  ["a file image", '<img src="file:///etc/passwd">'],
  ["a metadata image", '<img src="http://169.254.169.254/latest/">'],
  ["a protocol relative image", '<img src="//evil.example.test/a.png">'],
  ["a srcset", `<img srcset="${EVIL}/a.png 2x">`],
  ["a file frame", '<iframe src="file:///etc/passwd">x</iframe>'],
  ["a srcdoc frame", '<iframe srcdoc="<script>1</script>"></iframe>'],
  ["an object", `<object data="${EVIL}/a.swf"><embed src="x"></object>`],
  ["a stylesheet link", `<link rel="stylesheet" href="${EVIL}/a.css">`],
  ["a refresh", `<meta http-equiv="refresh" content="0;url=${EVIL}">`],
  ["a base", `<base href="${EVIL}/">`],
  ["a form", `<form action="${EVIL}"><button formaction="${EVIL}">x`],
  ["a text/html data image", '<img src="data:text/html,<script>1</script>">'],
  [
    "a data SVG with a handler",
    '<img src="data:image/svg+xml,<svg onload=alert(1)>">',
  ],
  [
    "a data SVG background",
    "<style>a{background:url(data:image/svg+xml;base64,PHN2Zz4=)}</style>",
  ],
  ["CSS imports", `<style>@import "${EVIL}";@import url(${EVIL});</style>`],
  ["an escaped import", `<style>@\\69mport url(${EVIL});</style>`],
  ["a commented import", `<style>@im/**/port "${EVIL}";</style>`],
  ["an unclosed style", `<style>@import "${EVIL}";`],
  ["a style with attributes", `<style id="a">@import "${EVIL}";</style>`],
  ["an escaped url()", `<style>a{background:u\\72l(${EVIL})}</style>`],
  ["a commented url()", `<style>a{background:u/**/rl(${EVIL})}</style>`],
  ["image-set", `<style>a{background:image-set("${EVIL}" 1x)}</style>`],
  [
    "a url() hidden between two strings",
    `<style>a{background:'url("data:image/png,' url(${EVIL}) '")'}</style>`,
  ],
  [
    "a custom property",
    `<style>a{--u:"${EVIL}";b:1;background:url(var(--u))}</style>`,
  ],
  ["an external font", `<style>@font-face{src:url(${EVIL}/f)}</style>`],
  ["a binding", "<style>a{-moz-binding:url(x);behavior:url(x.htc)}</style>"],
  ["a style attribute url()", `<p style="background:url(${EVIL})">x</p>`],
  [
    "a quoted entity url()",
    `<p style="background:url(&quot;${EVIL}&quot;)">x</p>`,
  ],
  [
    "a style breakout",
    '<style>a{content:"x</style><script>alert(1)</script>"}</style>',
  ],
  ["an SVG script", "<svg><script>alert(1)</script></svg>"],
  ["an SVG handler", "<svg onload=alert(1)></svg>"],
  [
    "a foreignObject",
    "<svg><foreignObject><iframe></iframe></foreignObject></svg>",
  ],
  ["an SVG link", '<svg><a xlink:href="javascript:1">x</a></svg>'],
  ["an SVG use", `<svg><use href="${EVIL}#a"/></svg>`],
  ["an SVG image", '<svg><image href="file:///etc/passwd"/></svg>'],
  [
    "an SVG animation",
    '<svg><animate attributeName="href" values="javascript:1"/></svg>',
  ],
  ["an SVG paint url()", `<svg><rect fill="url(${EVIL})"/></svg>`],
  [
    "markup in an SVG style",
    "<svg><style><img src=x onerror=alert(1)></style></svg>",
  ],
  [
    "entities in an SVG style",
    `<svg><style>&#64;import url(${EVIL});</style></svg>`,
  ],
  [
    "an encoded style end in SVG",
    "<svg><style>&lt;/style&gt;&lt;img src=x onerror=alert(1)&gt;</style></svg>",
  ],
  [
    "a CDATA style end",
    "<svg><style><![CDATA[</style><img src=x onerror=1>]]></style></svg>",
  ],
  [
    "a MathML confusion",
    "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>",
  ],
  ["a noscript breakout", "<noscript><p></noscript><img src=x onerror=1>"],
  ["a comment breakout", "<!--><img src=x onerror=alert(1)-->"],
  ["a template", "<template><img src=x onerror=alert(1)></template>"],
  // postcss and a browser disagree about where these url( tokens end.
  [
    "a url( in a selector",
    `<style>a.url(x") {} body{background:url(${EVIL}/p)} y{z:") {color:red}</style>`,
  ],
  [
    "a URL( after a combinator",
    `<style>p>URL(x"){}body{background:url(${EVIL}/p)}"){}</style>`,
  ],
  [
    "a url( in media params",
    `<style>@media screen.url(x") {} body{background:url(${EVIL}/p)} y{z:") {}</style>`,
  ],
  [
    "a non-breaking space in url(",
    `<style>a{color:+URL(\u00a0"data:image/png;,);}body{background:url(${EVIL}/n)}")}</style>`,
  ],
  [
    "a non-breaking space in an attribute",
    `<p style='color:+URL(\u00a0"data:image/png;,);x:url(${EVIL}/n)")'>x</p>`,
  ],
])("makes %s inert", (_, html) => {
  const once = sanitise(html).html;

  expect(once).not.toMatch(ACTIVE);
  expect(sanitise(once).html).toBe(once);
});

test("leaves escaped markup as text", () => {
  expect(sanitise("<p>&amp;lt;script&amp;gt;</p>").html).toContain(
    "<p>&amp;lt;script&amp;gt;</p>",
  );
});
