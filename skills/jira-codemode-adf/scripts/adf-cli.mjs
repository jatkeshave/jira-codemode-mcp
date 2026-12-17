#!/usr/bin/env node
import { readFileSync as e } from "node:fs";
import { resolve as t } from "node:path";
import { pathToFileURL as n } from "node:url";
// scripts/adf/types.ts
var r = /* @__PURE__ */ new Set([
	"http:",
	"https:",
	"mailto:"
]), i = /* @__PURE__ */ new Set(["http:", "https:"]);
function a(e) {
	return typeof e == "object" && !!e && !Array.isArray(e);
}
function o(e) {
	return a(e) && typeof e.type == "string";
}
function s(e, t) {
	if (!a(e.attrs) || !Object.hasOwn(e.attrs, t)) return;
	let n = e.attrs[t];
	return typeof n == "string" ? n : void 0;
}
function c(e, t) {
	if (!a(e.attrs) || !Object.hasOwn(e.attrs, t)) return;
	let n = e.attrs[t];
	return typeof n == "number" && Number.isFinite(n) ? n : void 0;
}
function l(e) {
	if (typeof e == "string" && /^\d+$/.test(e)) {
		let t = Number(e);
		if (Number.isFinite(t)) return new Date(t).toISOString().slice(0, 10);
	}
	return typeof e == "string" || typeof e == "number" ? String(e) : "";
}
function u(e) {
	for (let t = 0; t < e.length; t += 1) {
		let n = e.charCodeAt(t);
		if (n <= 31 || n === 127) return !0;
	}
	return !1;
}
function d(e, t = r) {
	if (typeof e != "string") return;
	let n = e.trim();
	if (!(n.length === 0 || u(n))) try {
		let e = new URL(n);
		return t.has(e.protocol) ? n : void 0;
	} catch {
		return;
	}
}
function f(e) {
	return d(e, i);
}
function p(e) {
	return typeof e.text == "string" ? e.text : Array.isArray(e.content) ? e.content.map((e) => o(e) ? p(e) : "").join("") : "";
}
// scripts/adf/exporters/to-html.ts
var m = /^#[0-9a-fA-F]{6}$/;
function h(e) {
	return e.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function g(e, t) {
	let n = h(e);
	if (!Array.isArray(t) || t.length === 0) return n;
	for (let e of t) if (a(e)) switch (e.type) {
		case "code":
			n = `<code>${n}</code>`;
			break;
		case "strong":
			n = `<strong>${n}</strong>`;
			break;
		case "em":
			n = `<em>${n}</em>`;
			break;
		case "strike":
			n = `<s>${n}</s>`;
			break;
		case "underline":
			n = `<u>${n}</u>`;
			break;
		case "subsup": {
			let t = a(e.attrs) && e.attrs.type === "sub" ? "sub" : "sup";
			n = `<${t}>${n}</${t}>`;
			break;
		}
		case "textColor": {
			let t = a(e.attrs) ? e.attrs.color : void 0;
			typeof t == "string" && m.test(t) && (n = `<span style="color: ${t}">${n}</span>`);
			break;
		}
		case "backgroundColor": {
			let t = a(e.attrs) ? e.attrs.color : void 0;
			typeof t == "string" && m.test(t) && (n = `<span style="background-color: ${t}">${n}</span>`);
			break;
		}
		case "link": {
			let t = a(e.attrs) ? d(e.attrs.href) : void 0;
			if (t) {
				let r = a(e.attrs) && typeof e.attrs.title == "string" ? ` title="${h(e.attrs.title)}"` : "";
				n = `<a href="${h(t)}"${r}>${n}</a>`;
			}
			break;
		}
	}
	return n;
}
function _(e) {
	switch (e.type) {
		case "text": return g(e.text ?? "", e.marks);
		case "hardBreak": return "<br>";
		case "mention": {
			let t = h(s(e, "id") ?? "");
			return `<span class="adf-mention" data-id="${t}">${h(s(e, "text") ?? (t ? `@${t}` : "@mention"))}</span>`;
		}
		case "date": {
			let t = h(l(s(e, "timestamp")));
			return `<time datetime="${t}">${t}</time>`;
		}
		case "status": return `<span class="adf-status" data-color="${h(s(e, "color") ?? "neutral")}">${h(s(e, "text") ?? "")}</span>`;
		case "emoji": return `<span class="adf-emoji">${h(s(e, "text") ?? s(e, "shortName") ?? "")}</span>`;
		case "inlineCard": {
			let t = d(s(e, "url"));
			if (t) {
				let e = h(t);
				return `<a class="adf-inline-card" href="${e}">${e}</a>`;
			}
			return "<span class=\"adf-inline-card\">[card]</span>";
		}
		case "placeholder": return `<span class="adf-placeholder">${h(s(e, "text") ?? "")}</span>`;
		case "inlineExtension": return `<span class="adf-extension">${h(s(e, "text") ?? s(e, "extensionKey") ?? "extension")}</span>`;
		case "mediaInline": return `<span class="adf-media-inline">${h(s(e, "alt") ?? s(e, "id") ?? "file")}</span>`;
		default: return Array.isArray(e.content) ? v(e.content) : "";
	}
}
function v(e) {
	return Array.isArray(e) ? e.map((e) => o(e) ? _(e) : "").join("") : "";
}
function y(e, t) {
	let n = Array.isArray(e.content) ? e.content : [];
	return `<${t}${t === "ol" && c(e, "order") !== void 0 && c(e, "order") !== 1 ? ` start="${Math.max(0, Math.trunc(c(e, "order") ?? 1))}"` : ""}>${n.filter(o).map((e) => `<li>${S(e.content)}</li>`).join("")}</${t}>`;
}
function b(e) {
	return `<ul class="adf-task-list">${(Array.isArray(e.content) ? e.content.filter(o) : []).map((e) => {
		if (e.type === "taskList") return `<li>${b(e)}</li>`;
		let t = s(e, "state") ?? "TODO", n = t === "DONE" ? " checked" : "", r = e.type === "blockTaskItem" ? S(e.content) : v(e.content);
		return `<li data-state="${h(t)}"><input type="checkbox" disabled${n}> ${r}</li>`;
	}).join("")}</ul>`;
}
function ee(e) {
	let t = e.type === "tableHeader" ? "th" : "td", n = [], r = c(e, "colspan"), i = c(e, "rowspan");
	return r && r > 1 && n.push(`colspan="${Math.trunc(r)}"`), i && i > 1 && n.push(`rowspan="${Math.trunc(i)}"`), `<${t}${n.length > 0 ? ` ${n.join(" ")}` : ""}>${S(e.content)}</${t}>`;
}
function te(e) {
	let t = Array.isArray(e.content) ? e.content.filter(o) : [], n = [], r = [];
	for (let e of t) {
		let t = Array.isArray(e.content) ? e.content.filter(o) : [], i = `<tr>${t.map(ee).join("")}</tr>`;
		n.length === 0 && r.length === 0 && t.some((e) => e.type === "tableHeader") ? n.push(i) : r.push(i);
	}
	return `<table>${n.length > 0 ? `<thead>${n.join("")}</thead>` : ""}${r.length > 0 ? `<tbody>${r.join("")}</tbody>` : ""}</table>`;
}
function x(e) {
	let t = f(s(e, "url")), n = h(s(e, "alt") ?? s(e, "id") ?? "media");
	return t ? `<img src="${h(t)}" alt="${n}">` : `<span class="adf-media">[media: ${n}]</span>`;
}
function ne(e) {
	switch (e.type) {
		case "paragraph": return `<p>${v(e.content)}</p>`;
		case "heading": {
			let t = Math.min(6, Math.max(1, Math.trunc(c(e, "level") ?? 1)));
			return `<h${t}>${v(e.content)}</h${t}>`;
		}
		case "blockquote": return `<blockquote>${S(e.content)}</blockquote>`;
		case "codeBlock": {
			let t = (s(e, "language") ?? "").replace(/[^A-Za-z0-9_+.-]/g, "");
			return `<pre><code${t ? ` class="language-${h(t)}"` : ""}>${h(p(e))}</code></pre>`;
		}
		case "bulletList": return y(e, "ul");
		case "orderedList": return y(e, "ol");
		case "taskList": return b(e);
		case "decisionList": return `<ul class="adf-decision-list">${(e.content ?? []).filter(o).map((e) => `<li>${v(e.content)}</li>`).join("")}</ul>`;
		case "panel": return `<div class="adf-panel" data-panel-type="${h(s(e, "panelType") ?? "info")}">${S(e.content)}</div>`;
		case "rule": return "<hr>";
		case "table": return te(e);
		case "expand":
		case "nestedExpand": return `<details><summary>${h(s(e, "title") ?? "Details")}</summary>${S(e.content)}</details>`;
		case "mediaSingle":
		case "mediaGroup": return `<figure class="adf-media-group">${S(e.content)}</figure>`;
		case "media": return x(e);
		case "caption": return `<figcaption>${v(e.content)}</figcaption>`;
		case "blockCard":
		case "embedCard": {
			let t = d(s(e, "url"));
			if (t) {
				let e = h(t);
				return `<div class="adf-card"><a href="${e}">${e}</a></div>`;
			}
			return "<div class=\"adf-card\">[card]</div>";
		}
		case "layoutSection": return `<div class="adf-layout-section">${S(e.content)}</div>`;
		case "layoutColumn": return `<div class="adf-layout-column">${S(e.content)}</div>`;
		case "bodiedExtension":
		case "multiBodiedExtension":
		case "bodiedSyncBlock": return `<div class="adf-extension">${S(e.content)}</div>`;
		case "extension":
		case "syncBlock": return `<div class="adf-extension">${h(s(e, "text") ?? s(e, "extensionKey") ?? e.type)}</div>`;
		default: return Array.isArray(e.content) ? S(e.content) : _(e);
	}
}
function S(e) {
	return Array.isArray(e) ? e.filter(o).map((e) => ne(e)).join("") : "";
}
function re(e) {
	return S(e.content);
}
// scripts/adf/exporters/to-markdown.ts
function ie(e) {
	let t = e.match(/`+/g), n = t ? Math.max(...t.map((e) => e.length)) : 0, r = "`".repeat(n + 1);
	return e.startsWith("`") || e.endsWith("`") ? `${r} ${e} ${r}` : `${r}${e}${r}`;
}
function ae(e, t) {
	if (!Array.isArray(t) || t.length === 0) return e;
	let n = t.some((e) => e.type === "code") ? ie(e) : e;
	for (let e of t) if (a(e)) switch (e.type) {
		case "code": break;
		case "strong":
			n = `**${n}**`;
			break;
		case "em":
			n = `*${n}*`;
			break;
		case "strike":
			n = `~~${n}~~`;
			break;
		case "underline":
			n = `<u>${n}</u>`;
			break;
		case "subsup":
			n = (a(e.attrs) ? e.attrs.type : void 0) === "sub" ? `~${n}~` : `^${n}^`;
			break;
		case "link": {
			let t = a(e.attrs) ? d(e.attrs.href) : void 0;
			if (t) {
				let r = a(e.attrs) && typeof e.attrs.title == "string" ? ` "${e.attrs.title.replace(/"/g, "\\\"")}"` : "";
				n = `[${n}](${t}${r})`;
			}
			break;
		}
	}
	return n;
}
function C(e) {
	switch (e.type) {
		case "text": return ae(e.text ?? "", e.marks);
		case "hardBreak": return "  \n";
		case "mention": {
			let t = s(e, "text");
			if (t) return t;
			let n = s(e, "id");
			return n ? `@${n}` : "@mention";
		}
		case "date": return l(s(e, "timestamp"));
		case "status": return `\`[${s(e, "text") ?? ""}]\``;
		case "emoji": return s(e, "text") ?? s(e, "shortName") ?? "";
		case "inlineCard": {
			let t = d(s(e, "url"));
			return t ? `[${t}](${t})` : "[card]";
		}
		case "placeholder": return s(e, "text") ?? "";
		case "inlineExtension": return s(e, "text") ?? `[${s(e, "extensionKey") ?? "extension"}]`;
		case "mediaInline": return `[media: ${s(e, "alt") ?? s(e, "id") ?? "file"}]`;
		default: return Array.isArray(e.content) ? w(e.content) : "";
	}
}
function w(e) {
	return Array.isArray(e) ? e.map((e) => o(e) ? C(e) : "").join("") : "";
}
function T(e) {
	return e.split("\n").map((e) => e.length > 0 ? `> ${e}` : ">").join("\n");
}
function E(e) {
	let t = p(e), n = t.match(/`{3,}/g), r = n ? Math.max(...n.map((e) => e.length)) : 0, i = "`".repeat(Math.max(3, r + 1));
	return `${i}${(s(e, "language") ?? "").replace(/[^A-Za-z0-9_+.-]/g, "")}\n${t}\n${i}`;
}
function D(e, t, n) {
	if (!Array.isArray(e)) return "";
	let r = "  ".repeat(t), i = [];
	for (let a = 0; a < e.length; a += 1) {
		let s = e[a];
		if (!o(s)) continue;
		let c = n === void 0 ? "-" : `${n + a}.`, l = Array.isArray(s.content) ? s.content : [], u = l[0], d = u && o(u) ? M(u, t + 1) : "";
		i.push(`${r}${c} ${d}`.trimEnd());
		for (let e = 1; e < l.length; e += 1) {
			let n = l[e];
			if (!o(n)) continue;
			let r = M(n, t + 1);
			r.length > 0 && i.push(r);
		}
	}
	return i.join("\n");
}
function O(e, t) {
	let n = Array.isArray(e.content) ? e.content : [], r = "  ".repeat(t), i = [];
	for (let e of n) {
		if (!o(e)) continue;
		if (e.type === "taskList") {
			i.push(O(e, t + 1));
			continue;
		}
		let n = s(e, "state") === "DONE" ? "x" : " ", a = e.type === "blockTaskItem" ? N(e.content, t + 1).replace(/\n+/g, " ") : w(e.content);
		i.push(`${r}- [${n}] ${a}`.trimEnd());
	}
	return i.join("\n");
}
function k(e) {
	return e.replace(/\|/g, "\\|").replace(/\n+/g, "<br>");
}
function A(e) {
	let t = Array.isArray(e.content) ? e.content.filter(o) : [];
	if (t.length === 0) return "";
	let n = t.map((e) => {
		let t = Array.isArray(e.content) ? e.content.filter(o) : [];
		return {
			isHeaderRow: t.length > 0 && t.every((e) => e.type === "tableHeader"),
			values: t.map((e) => k(N(e.content, 0)))
		};
	}), r = Math.max(1, ...n.map((e) => e.values.length)), i = (e) => {
		let t = [...e];
		for (; t.length < r;) t.push("");
		return `| ${t.join(" | ")} |`;
	}, a = `| ${Array.from({ length: r }, () => "---").join(" | ")} |`, s = [], c = n[0];
	if (c?.isHeaderRow) {
		s.push(i(c.values)), s.push(a);
		for (let e = 1; e < n.length; e += 1) {
			let t = n[e];
			t && s.push(i(t.values));
		}
	} else {
		s.push(i([])), s.push(a);
		for (let e of n) s.push(i(e.values));
	}
	return s.join("\n");
}
function j(e) {
	let t = f(s(e, "url")), n = s(e, "alt") ?? s(e, "id") ?? "media";
	return t ? `![${n}](${t})` : `[media: ${n}]`;
}
function M(e, t) {
	switch (e.type) {
		case "paragraph": return w(e.content);
		case "heading": {
			let t = c(e, "level") ?? 1, n = Math.min(6, Math.max(1, Math.trunc(t)));
			return `${"#".repeat(n)} ${w(e.content)}`.trimEnd();
		}
		case "blockquote": return T(N(e.content, t));
		case "codeBlock": return E(e);
		case "bulletList": return D(e.content, t);
		case "orderedList": return D(e.content, t, c(e, "order") ?? 1);
		case "taskList": return O(e, t);
		case "decisionList": return (e.content ?? []).map((e) => `- [DECISION] ${w(e.content)}`).join("\n");
		case "panel": {
			let n = (s(e, "panelType") ?? "info").toUpperCase(), r = N(e.content, t);
			return T(r.length > 0 ? `**${n}:**\n\n${r}` : `**${n}**`);
		}
		case "rule": return "---";
		case "table": return A(e);
		case "expand":
		case "nestedExpand": {
			let n = s(e, "title") ?? "Details", r = N(e.content, t);
			return T(r.length > 0 ? `**${n}**\n\n${r}` : `**${n}**`);
		}
		case "mediaSingle":
		case "mediaGroup": return N(e.content, t);
		case "media": return j(e);
		case "caption": return `*${w(e.content)}*`;
		case "blockCard":
		case "embedCard": {
			let t = d(s(e, "url"));
			return t ? `[${t}](${t})` : "[card]";
		}
		case "layoutSection":
		case "layoutColumn":
		case "bodiedExtension":
		case "multiBodiedExtension":
		case "bodiedSyncBlock": return N(e.content, t);
		case "extension":
		case "syncBlock": return s(e, "text") ?? `[${s(e, "extensionKey") ?? e.type}]`;
		default: return Array.isArray(e.content) ? N(e.content, t) : C(e);
	}
}
function N(e, t) {
	if (!Array.isArray(e)) return "";
	let n = [];
	for (let r of e) {
		if (!o(r)) continue;
		let e = M(r, t);
		e.length > 0 && n.push(e);
	}
	return n.join("\n\n");
}
function oe(e) {
	return N(e.content, 0);
}
// scripts/adf/exporters/to-text.ts
function P(e) {
	switch (e.type) {
		case "text": return e.text ?? "";
		case "hardBreak": return "\n";
		case "mention": {
			let t = s(e, "text");
			if (t) return t;
			let n = s(e, "id");
			return n ? `@${n}` : "@mention";
		}
		case "date": return l(s(e, "timestamp"));
		case "status": return `[${s(e, "text") ?? ""}]`;
		case "emoji": return s(e, "text") ?? s(e, "shortName") ?? "";
		case "inlineCard": {
			let t = s(e, "url");
			return d(t) ?? t ?? "[card]";
		}
		case "placeholder": return s(e, "text") ?? "";
		case "inlineExtension": return s(e, "text") ?? `[${s(e, "extensionKey") ?? "extension"}]`;
		case "mediaInline": return `[media: ${s(e, "alt") ?? s(e, "id") ?? "file"}]`;
		default: return Array.isArray(e.content) ? F(e.content) : "";
	}
}
function F(e) {
	return Array.isArray(e) ? e.map((e) => o(e) ? P(e) : "").join("") : "";
}
function I(e, t) {
	return e.split("\n").map((e) => e.length > 0 ? `${t}${e}` : t.trimEnd()).join("\n");
}
function L(e, t, n) {
	if (!Array.isArray(e)) return "";
	let r = "  ".repeat(t), i = [];
	for (let a = 0; a < e.length; a += 1) {
		let s = e[a];
		if (!o(s)) continue;
		let c = n === void 0 ? "-" : `${n + a}.`, l = Array.isArray(s.content) ? s.content : [], u = l[0], d = u && o(u) ? B(u, t + 1).replace(/\n/g, " ") : "";
		i.push(`${r}${c} ${d}`.trimEnd());
		for (let e = 1; e < l.length; e += 1) {
			let n = l[e];
			if (!o(n)) continue;
			let r = B(n, t + 1);
			r.length > 0 && i.push(r);
		}
	}
	return i.join("\n");
}
function se(e, t) {
	let n = Array.isArray(e.content) ? e.content : [], r = "  ".repeat(t), i = [];
	for (let e of n) {
		if (!o(e)) continue;
		if (e.type === "taskList") {
			i.push(se(e, t + 1));
			continue;
		}
		let n = s(e, "state") === "DONE" ? "[x]" : "[ ]", a = e.type === "blockTaskItem" ? V(e.content, t + 1) : F(e.content);
		i.push(`${r}${n} ${a}`.trimEnd());
	}
	return i.join("\n");
}
function R(e) {
	let t = Array.isArray(e.content) ? e.content : [], n = [];
	for (let e of t) {
		if (!o(e) || !Array.isArray(e.content)) continue;
		let t = e.content.map((e) => o(e) ? V(e.content, 0).replace(/\n+/g, " ") : "");
		n.push(t.join(" | "));
	}
	return n.join("\n");
}
function z(e) {
	return `[media: ${s(e, "alt") ?? s(e, "url") ?? s(e, "id") ?? "file"}]`;
}
function B(e, t) {
	switch (e.type) {
		case "paragraph":
		case "heading":
		case "caption": return F(e.content);
		case "blockquote": return I(V(e.content, t), "> ");
		case "codeBlock": return p(e);
		case "bulletList": return L(e.content, t);
		case "orderedList": return L(e.content, t, c(e, "order") ?? 1);
		case "taskList": return se(e, t);
		case "decisionList": return (e.content ?? []).map((e) => `[DECISION] ${F(e.content)}`).join("\n");
		case "panel": {
			let n = (s(e, "panelType") ?? "info").toUpperCase(), r = V(e.content, t);
			return r.length > 0 ? `[${n}]\n${r}` : `[${n}]`;
		}
		case "rule": return "---";
		case "table": return R(e);
		case "expand":
		case "nestedExpand": {
			let n = s(e, "title"), r = V(e.content, t);
			return n ? `[${n}]\n${r}` : r;
		}
		case "mediaSingle":
		case "mediaGroup": return V(e.content, t);
		case "media": return z(e);
		case "blockCard":
		case "embedCard": {
			let t = s(e, "url");
			return d(t) ?? t ?? "[card]";
		}
		case "layoutSection":
		case "layoutColumn":
		case "bodiedExtension":
		case "multiBodiedExtension":
		case "bodiedSyncBlock": return V(e.content, t);
		case "extension":
		case "syncBlock": return s(e, "text") ?? `[${s(e, "extensionKey") ?? e.type}]`;
		default: return Array.isArray(e.content) ? V(e.content, t) : P(e);
	}
}
function V(e, t) {
	if (!Array.isArray(e)) return "";
	let n = [];
	for (let r of e) {
		if (!o(r)) continue;
		let e = B(r, t);
		e.length > 0 && n.push(e);
	}
	return n.join("\n\n");
}
function H(e) {
	return V(e.content, 0);
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/deep-compare-strict.js
function U(e, t) {
	let n = typeof e;
	if (n !== typeof t) return !1;
	let r = Array.isArray(e);
	if (r !== Array.isArray(t)) return !1;
	if (r) {
		let n = e.length;
		if (n !== t.length) return !1;
		for (let r = 0; r < n; r++) if (!U(e[r], t[r])) return !1;
		return !0;
	}
	if (n === "object") {
		if (!e || !t) return e === t;
		let n = Object.keys(e), r = Object.keys(t);
		if (n.length !== r.length) return !1;
		for (let r of n) if (!Object.prototype.hasOwnProperty.call(t, r) || !U(e[r], t[r])) return !1;
		return !0;
	}
	return e === t;
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/pointer.js
function W(e) {
	return encodeURI(G(e)).replace(/#/g, "%23");
}
function G(e) {
	return e.replace(/~/g, "~0").replace(/\//g, "~1");
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/dereference.js
var K = /^[A-Za-z0-9._~!$&'()*+,;=:@/?-]$/, ce = /^%[0-9A-Fa-f]{2}$/, q = /^[A-Za-z0-9._~-]$/;
function le(e) {
	let t = "";
	for (let n = 0; n < e.length;) {
		let r = e[n], i = e.slice(n, n + 3);
		if (r === "%" && ce.test(i)) {
			let e = String.fromCharCode(parseInt(i.slice(1), 16));
			t += q.test(e) ? e : i.toUpperCase(), n += 3;
			continue;
		}
		let a = String.fromCodePoint(e.codePointAt(n));
		t += K.test(a) ? a : encodeURIComponent(a), n += a.length;
	}
	return t;
}
function J(e, t) {
	let n = new URL(e, t.href);
	return n.hash = n.hash ? le(n.hash.slice(1)) : "", n;
}
var Y = {
	prefixItems: !0,
	items: !0,
	allOf: !0,
	anyOf: !0,
	oneOf: !0
}, ue = {
	$defs: !0,
	definitions: !0,
	properties: !0,
	patternProperties: !0,
	dependentSchemas: !0
}, de = {
	id: !0,
	$id: !0,
	$ref: !0,
	$schema: !0,
	$anchor: !0,
	$vocabulary: !0,
	$comment: !0,
	default: !0,
	enum: !0,
	const: !0,
	required: !0,
	dependentRequired: !0,
	type: !0,
	maximum: !0,
	minimum: !0,
	exclusiveMaximum: !0,
	exclusiveMinimum: !0,
	multipleOf: !0,
	maxLength: !0,
	minLength: !0,
	pattern: !0,
	format: !0,
	maxItems: !0,
	minItems: !0,
	uniqueItems: !0,
	maxProperties: !0,
	minProperties: !0
}, fe = typeof self < "u" && self.location && self.location.origin !== "null" ? new URL(self.location.origin + self.location.pathname + location.search) : new URL("https://github.com/cfworker");
function X(e, t = Object.create(null), n = fe, r = "", i = !0) {
	if (e && typeof e == "object" && !Array.isArray(e)) {
		let a = e.$id || e.id;
		if (a && i) {
			let o = J(a, n);
			o.hash.length > 1 ? t[o.href] = e : (o.hash = "", r === "" ? n = o : (X(e, t, n), i = !1));
		}
	} else if (e !== !0 && e !== !1) return t;
	let a = n.href + (r ? "#" + r : "");
	if (t[a] !== void 0 && t[a] !== e) throw Error(`Duplicate schema URI "${a}".`);
	if (t[a] = e, e === !0 || e === !1) return t;
	if (e.__absolute_uri__ === void 0 && Object.defineProperty(e, "__absolute_uri__", {
		enumerable: !1,
		value: a
	}), e.$ref && e.__absolute_ref__ === void 0) {
		let t = J(e.$ref, n);
		Object.defineProperty(e, "__absolute_ref__", {
			enumerable: !1,
			value: t.href
		});
	}
	if (e.$recursiveRef && e.__absolute_recursive_ref__ === void 0) {
		let t = J(e.$recursiveRef, n);
		Object.defineProperty(e, "__absolute_recursive_ref__", {
			enumerable: !1,
			value: t.href
		});
	}
	if (e.$anchor && i) {
		let r = J("#" + e.$anchor, n);
		t[r.href] = e;
	}
	for (let a in e) {
		if (de[a]) continue;
		let o = `${r}/${W(a)}`, s = e[a];
		if (Array.isArray(s)) {
			if (Y[a]) {
				let e = s.length;
				for (let r = 0; r < e; r++) X(s[r], t, n, `${o}/${r}`, i);
			}
		} else if (ue[a]) for (let e in s) X(s[e], t, n, `${o}/${W(e)}`, i);
		else X(s, t, n, o, i);
	}
	return t;
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/format.js
var pe = /^(\d\d\d\d)-(\d\d)-(\d\d)$/, me = [
	0,
	31,
	28,
	31,
	30,
	31,
	30,
	31,
	31,
	30,
	31,
	30,
	31
], he = /^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|([+-])(\d\d):(\d\d))?$/i, ge = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*$/i, _e = /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i, ve = /^(?:(?:[^\x00-\x20\x7f"<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i, ye = /^(?:(?:https?|ftp):\/\/)(?:\S+(?::\S*)?@)?(?:(?!10(?:\.\d{1,3}){3})(?!127(?:\.\d{1,3}){3})(?!169\.254(?:\.\d{1,3}){2})(?!192\.168(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)(?:\.(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu, be = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i, xe = /^(?:\/(?:[^~/]|~0|~1)*)*$/, Se = /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i, Ce = /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/, we = /^("(?:[\x20-\x21\x23-\x5b\x5d-\x7e]|\\[\x20-\x7e])*"|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+)@(.+)$/i, Te = (e) => {
	let t = e.match(we);
	if (!t) return !1;
	let n = t[1], r = t[2];
	if (!n || !r || n.length > 64 || r.length > 253 || n[0] !== "\"" && (n[0] === "." || n.endsWith(".") || n.includes(".."))) return !1;
	if (r.startsWith("[") && r.endsWith("]")) {
		let e = r.slice(1, -1);
		return /^ipv6:/i.test(e) ? De.test(e.slice(5)) : Ee.test(e);
	}
	return ge.test(r);
}, Ee = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/, De = /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i, Oe = (e) => /^P(?:\d+W|(?:(?:\d+Y(?:\d+M(?:\d+D)?)?|\d+M(?:\d+D)?|\d+D)(?:T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S))?|T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S)))$/.test(e);
function Z(e) {
	return e.test.bind(e);
}
var ke = {
	date: je,
	time: Me.bind(void 0, !0),
	"date-time": Pe,
	duration: Oe,
	uri: Le,
	"uri-reference": Z(_e),
	"uri-template": Z(ve),
	url: Z(ye),
	email: Te,
	hostname: Z(ge),
	ipv4: Z(Ee),
	ipv6: Z(De),
	regex: ze,
	uuid: Z(be),
	"json-pointer": Z(xe),
	"json-pointer-uri-fragment": Z(Se),
	"relative-json-pointer": Z(Ce)
};
function Ae(e) {
	return e % 4 == 0 && (e % 100 != 0 || e % 400 == 0);
}
function je(e) {
	let t = e.match(pe);
	if (!t) return !1;
	let n = t[1], r = t[2], i = t[3];
	if (!n || !r || !i) return !1;
	let a = +n, o = +r, s = +i, c = o == 2 && Ae(a) ? 29 : me[o];
	return o >= 1 && o <= 12 && s >= 1 && c !== void 0 && s <= c;
}
function Me(e, t) {
	let n = t.match(he);
	if (!n) return !1;
	let r = n[1], i = n[2], a = n[3];
	if (!r || !i || !a) return !1;
	let o = +r, s = +i, c = +a, l = n[5], u = n[6], d = +(n[7] ?? 0), f = +(n[8] ?? 0);
	if (o > 23 || s > 59 || c > 60 || d > 23 || f > 59 || e && l === void 0) return !1;
	if (c < 60) return !0;
	let p = u === "+" ? 1 : u === "-" ? -1 : 0;
	return (o * 60 + s - p * (d * 60 + f) + 1440) % 1440 == 1439;
}
var Ne = /t|\s/i;
function Pe(e) {
	let [t, n, r] = e.split(Ne);
	return t !== void 0 && n !== void 0 && r === void 0 && je(t) && Me(!0, n);
}
var Fe = /\/|:/, Ie = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
function Le(e) {
	return Fe.test(e) && Ie.test(e);
}
var Re = /[^\\]\\Z/;
function ze(e) {
	if (Re.test(e)) return !1;
	try {
		return new RegExp(e, "u"), !0;
	} catch {
		return !1;
	}
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/ucs2-length.js
function Be(e) {
	let t = 0, n = e.length, r = 0, i;
	for (; r < n;) t++, i = e.charCodeAt(r++), i >= 55296 && i <= 56319 && r < n && (i = e.charCodeAt(r), (i & 64512) == 56320 && r++);
	return t;
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/validate.js
function Q(e, t) {
	return Object.prototype.hasOwnProperty.call(e, t);
}
function Ve(e) {
	let t = Math.abs(e).toString().split("e"), n = t[0], r = t[1] ?? "0", i = n.indexOf("."), a = i === -1 ? 0 : n.length - i - 1;
	return [BigInt(n.replace(".", "")), Number(r) - a];
}
function He(e, t) {
	if (!Number.isFinite(e) || !Number.isFinite(t) || t <= 0) return !1;
	let [n, r] = Ve(e), [i, a] = Ve(t), o = r - a;
	return o >= 0 ? n * 10n ** BigInt(o) % i == 0n : n % (i * 10n ** BigInt(-o)) == 0n;
}
function $(e, t, n = "2019-09", r = X(t), i = !0, a = null, o = "#", s = "#", c = Object.create(null)) {
	if (t === !0) return {
		valid: !0,
		errors: []
	};
	if (t === !1) return {
		valid: !1,
		errors: [{
			instanceLocation: o,
			keyword: "false",
			keywordLocation: o,
			error: "False boolean schema."
		}]
	};
	let l = typeof e, u;
	switch (l) {
		case "boolean":
		case "number":
		case "string":
			u = l;
			break;
		case "object":
			u = e === null ? "null" : Array.isArray(e) ? "array" : "object";
			break;
		default: throw Error(`Instances of "${l}" type are not supported.`);
	}
	let { $ref: d, $recursiveRef: f, $recursiveAnchor: p, type: m, const: h, enum: g, required: _, not: v, anyOf: y, allOf: b, oneOf: ee, if: te, then: x, else: ne, format: S, properties: re, patternProperties: ie, additionalProperties: ae, unevaluatedProperties: C, minProperties: w, maxProperties: T, propertyNames: E, dependentRequired: D, dependentSchemas: O, dependencies: k, prefixItems: A, items: j, additionalItems: M, unevaluatedItems: N, contains: oe, minContains: P, maxContains: F, minItems: I, maxItems: L, uniqueItems: se, minimum: R, maximum: z, exclusiveMinimum: B, exclusiveMaximum: V, multipleOf: H, minLength: G, maxLength: K, pattern: ce, __absolute_ref__: q, __absolute_recursive_ref__: le } = t, J = [];
	if (p === !0 && a === null && (a = t), f === "#") {
		let l = a === null ? r[le] : a, u = `${s}/$recursiveRef`, d = $(e, a === null ? t : a, n, r, i, l, o, u, c);
		d.valid || J.push({
			instanceLocation: o,
			keyword: "$recursiveRef",
			keywordLocation: u,
			error: "A subschema had errors."
		}, ...d.errors);
	}
	if (d !== void 0) {
		let t = r[q || d];
		if (t === void 0) {
			let e = `Unresolved $ref "${d}".`;
			throw q && q !== d && (e += `  Absolute URI "${q}".`), e += `\nKnown schemas:\n- ${Object.keys(r).join("\n- ")}`, Error(e);
		}
		let l = `${s}/$ref`, u = $(e, t, n, r, i, a, o, l, c);
		if (u.valid || J.push({
			instanceLocation: o,
			keyword: "$ref",
			keywordLocation: l,
			error: "A subschema had errors."
		}, ...u.errors), n === "4" || n === "7") return {
			valid: J.length === 0,
			errors: J
		};
	}
	if (Array.isArray(m)) {
		let t = m.length, n = !1;
		for (let r = 0; r < t; r++) if (u === m[r] || m[r] === "integer" && u === "number" && e % 1 == 0 && e === e) {
			n = !0;
			break;
		}
		n || J.push({
			instanceLocation: o,
			keyword: "type",
			keywordLocation: `${s}/type`,
			error: `Instance type "${u}" is invalid. Expected "${m.join("\", \"")}".`
		});
	} else m === "integer" ? (u !== "number" || e % 1 || e !== e) && J.push({
		instanceLocation: o,
		keyword: "type",
		keywordLocation: `${s}/type`,
		error: `Instance type "${u}" is invalid. Expected "${m}".`
	}) : m !== void 0 && u !== m && J.push({
		instanceLocation: o,
		keyword: "type",
		keywordLocation: `${s}/type`,
		error: `Instance type "${u}" is invalid. Expected "${m}".`
	});
	if (h !== void 0 && (u === "object" || u === "array" ? U(e, h) || J.push({
		instanceLocation: o,
		keyword: "const",
		keywordLocation: `${s}/const`,
		error: `Instance does not match ${JSON.stringify(h)}.`
	}) : e !== h && J.push({
		instanceLocation: o,
		keyword: "const",
		keywordLocation: `${s}/const`,
		error: `Instance does not match ${JSON.stringify(h)}.`
	})), g !== void 0 && (u === "object" || u === "array" ? g.some((t) => U(e, t)) || J.push({
		instanceLocation: o,
		keyword: "enum",
		keywordLocation: `${s}/enum`,
		error: `Instance does not match any of ${JSON.stringify(g)}.`
	}) : g.some((t) => e === t) || J.push({
		instanceLocation: o,
		keyword: "enum",
		keywordLocation: `${s}/enum`,
		error: `Instance does not match any of ${JSON.stringify(g)}.`
	})), v !== void 0) {
		let t = `${s}/not`;
		$(e, v, n, r, i, a, o, t).valid && J.push({
			instanceLocation: o,
			keyword: "not",
			keywordLocation: t,
			error: "Instance matched \"not\" schema."
		});
	}
	let Y = [];
	if (y !== void 0) {
		let t = `${s}/anyOf`, l = J.length, u = !1;
		for (let [s, l] of y.entries()) {
			let d = Object.create(c), f = $(e, l, n, r, i, p === !0 ? a : null, o, `${t}/${s}`, d);
			J.push(...f.errors), u ||= f.valid, f.valid && Y.push(d);
		}
		u ? J.length = l : J.splice(l, 0, {
			instanceLocation: o,
			keyword: "anyOf",
			keywordLocation: t,
			error: "Instance does not match any subschemas."
		});
	}
	if (b !== void 0) {
		let t = `${s}/allOf`, l = J.length, u = !0;
		for (let [s, l] of b.entries()) {
			let d = Object.create(c), f = $(e, l, n, r, i, p === !0 ? a : null, o, `${t}/${s}`, d);
			J.push(...f.errors), u &&= f.valid, f.valid && Y.push(d);
		}
		u ? J.length = l : J.splice(l, 0, {
			instanceLocation: o,
			keyword: "allOf",
			keywordLocation: t,
			error: "Instance does not match every subschema."
		});
	}
	if (ee !== void 0) {
		let t = `${s}/oneOf`, l = J.length, u = ee.filter((s, l) => {
			let u = Object.create(c), d = $(e, s, n, r, i, p === !0 ? a : null, o, `${t}/${l}`, u);
			return J.push(...d.errors), d.valid && Y.push(u), d.valid;
		}).length;
		u === 1 ? J.length = l : J.splice(l, 0, {
			instanceLocation: o,
			keyword: "oneOf",
			keywordLocation: t,
			error: `Instance does not match exactly one subschema (${u} matches).`
		});
	}
	if ((u === "object" || u === "array") && Object.assign(c, ...Y), te !== void 0) {
		let t = `${s}/if`, l = Object.create(null);
		if ($(e, te, n, r, i, a, o, t, l).valid) {
			if (Object.assign(c, l), x !== void 0) {
				let l = $(e, x, n, r, i, a, o, `${s}/then`, c);
				l.valid || J.push({
					instanceLocation: o,
					keyword: "if",
					keywordLocation: t,
					error: "Instance does not match \"then\" schema."
				}, ...l.errors);
			}
		} else if (ne !== void 0) {
			let l = $(e, ne, n, r, i, a, o, `${s}/else`, c);
			l.valid || J.push({
				instanceLocation: o,
				keyword: "if",
				keywordLocation: t,
				error: "Instance does not match \"else\" schema."
			}, ...l.errors);
		}
	}
	if (u === "object") {
		if (_ !== void 0) for (let t of _) Q(e, t) || J.push({
			instanceLocation: o,
			keyword: "required",
			keywordLocation: `${s}/required`,
			error: `Instance does not have required property "${t}".`
		});
		let t = Object.keys(e);
		if (w !== void 0 && t.length < w && J.push({
			instanceLocation: o,
			keyword: "minProperties",
			keywordLocation: `${s}/minProperties`,
			error: `Instance does not have at least ${w} properties.`
		}), T !== void 0 && t.length > T && J.push({
			instanceLocation: o,
			keyword: "maxProperties",
			keywordLocation: `${s}/maxProperties`,
			error: `Instance does not have at least ${T} properties.`
		}), E !== void 0) {
			let t = `${s}/propertyNames`;
			for (let s in e) {
				let e = `${o}/${W(s)}`, c = $(s, E, n, r, i, a, e, t);
				c.valid || J.push({
					instanceLocation: o,
					keyword: "propertyNames",
					keywordLocation: t,
					error: `Property name "${s}" does not match schema.`
				}, ...c.errors);
			}
		}
		if (D !== void 0) {
			let t = `${s}/dependantRequired`;
			for (let n in D) if (Q(e, n)) {
				let r = D[n];
				for (let i of r) Q(e, i) || J.push({
					instanceLocation: o,
					keyword: "dependentRequired",
					keywordLocation: t,
					error: `Instance has "${n}" but does not have "${i}".`
				});
			}
		}
		if (O !== void 0) for (let [t, l] of Object.entries(O)) {
			let u = `${s}/dependentSchemas`;
			if (Q(e, t)) {
				let s = $(e, l, n, r, i, a, o, `${u}/${W(t)}`, c);
				s.valid || J.push({
					instanceLocation: o,
					keyword: "dependentSchemas",
					keywordLocation: u,
					error: `Instance has "${t}" but does not match dependant schema.`
				}, ...s.errors);
			}
		}
		if (k !== void 0) {
			let t = `${s}/dependencies`;
			for (let s in k) if (Q(e, s)) {
				let c = k[s];
				if (Array.isArray(c)) for (let n of c) Q(e, n) || J.push({
					instanceLocation: o,
					keyword: "dependencies",
					keywordLocation: t,
					error: `Instance has "${s}" but does not have "${n}".`
				});
				else {
					let l = $(e, c, n, r, i, a, o, `${t}/${W(s)}`);
					l.valid || J.push({
						instanceLocation: o,
						keyword: "dependencies",
						keywordLocation: t,
						error: `Instance has "${s}" but does not match dependant schema.`
					}, ...l.errors);
				}
			}
		}
		let l = Object.create(null), u = !1;
		if (re !== void 0) {
			let t = `${s}/properties`;
			for (let [s, d] of Object.entries(re)) {
				if (!Q(e, s)) continue;
				let f = `${o}/${W(s)}`, p = $(e[s], d, n, r, i, a, f, `${t}/${W(s)}`);
				if (l[s] = !0, p.valid) c[s] = !0;
				else if (u = i, J.push({
					instanceLocation: o,
					keyword: "properties",
					keywordLocation: t,
					error: `Property "${s}" does not match schema.`
				}, ...p.errors), u) break;
			}
		}
		if (!u && ie !== void 0) {
			let t = `${s}/patternProperties`;
			for (let [s, d] of Object.entries(ie)) {
				let f = new RegExp(s, "u");
				for (let p in e) {
					if (!f.test(p)) continue;
					let m = `${o}/${W(p)}`, h = $(e[p], d, n, r, i, a, m, `${t}/${W(s)}`);
					l[p] = !0, h.valid ? c[p] = !0 : (u = i, J.push({
						instanceLocation: o,
						keyword: "patternProperties",
						keywordLocation: t,
						error: `Property "${p}" matches pattern "${s}" but does not match associated schema.`
					}, ...h.errors));
				}
			}
		}
		if (!u && ae !== void 0) {
			let t = `${s}/additionalProperties`;
			for (let s in e) {
				if (l[s]) continue;
				let d = `${o}/${W(s)}`, f = $(e[s], ae, n, r, i, a, d, t);
				f.valid ? c[s] = !0 : (u = i, J.push({
					instanceLocation: o,
					keyword: "additionalProperties",
					keywordLocation: t,
					error: `Property "${s}" does not match additional properties schema.`
				}, ...f.errors));
			}
		} else if (!u && C !== void 0) {
			let t = `${s}/unevaluatedProperties`;
			for (let s in e) if (!c[s]) {
				let l = `${o}/${W(s)}`, u = $(e[s], C, n, r, i, a, l, t);
				u.valid ? c[s] = !0 : J.push({
					instanceLocation: o,
					keyword: "unevaluatedProperties",
					keywordLocation: t,
					error: `Property "${s}" does not match unevaluated properties schema.`
				}, ...u.errors);
			}
		}
	} else if (u === "array") {
		L !== void 0 && e.length > L && J.push({
			instanceLocation: o,
			keyword: "maxItems",
			keywordLocation: `${s}/maxItems`,
			error: `Array has too many items (${e.length} > ${L}).`
		}), I !== void 0 && e.length < I && J.push({
			instanceLocation: o,
			keyword: "minItems",
			keywordLocation: `${s}/minItems`,
			error: `Array has too few items (${e.length} < ${I}).`
		});
		let t = e.length, l = 0, u = !1;
		if (A !== void 0) {
			let d = `${s}/prefixItems`, f = Math.min(A.length, t);
			for (; l < f; l++) {
				let t = $(e[l], A[l], n, r, i, a, `${o}/${l}`, `${d}/${l}`);
				if (c[l] = !0, !t.valid && (u = i, J.push({
					instanceLocation: o,
					keyword: "prefixItems",
					keywordLocation: d,
					error: "Items did not match schema."
				}, ...t.errors), u)) break;
			}
		}
		if (j !== void 0) {
			let d = `${s}/items`;
			if (Array.isArray(j)) {
				let s = Math.min(j.length, t);
				for (; l < s; l++) {
					let t = $(e[l], j[l], n, r, i, a, `${o}/${l}`, `${d}/${l}`);
					if (c[l] = !0, !t.valid && (u = i, J.push({
						instanceLocation: o,
						keyword: "items",
						keywordLocation: d,
						error: "Items did not match schema."
					}, ...t.errors), u)) break;
				}
			} else for (; l < t; l++) {
				let t = $(e[l], j, n, r, i, a, `${o}/${l}`, d);
				if (c[l] = !0, !t.valid && (u = i, J.push({
					instanceLocation: o,
					keyword: "items",
					keywordLocation: d,
					error: "Items did not match schema."
				}, ...t.errors), u)) break;
			}
			if (!u && M !== void 0) {
				let d = `${s}/additionalItems`;
				for (; l < t; l++) {
					let t = $(e[l], M, n, r, i, a, `${o}/${l}`, d);
					c[l] = !0, t.valid || (u = i, J.push({
						instanceLocation: o,
						keyword: "additionalItems",
						keywordLocation: d,
						error: "Items did not match additional items schema."
					}, ...t.errors));
				}
			}
		}
		if (oe !== void 0) {
			if (t === 0 && P === void 0) J.push({
				instanceLocation: o,
				keyword: "contains",
				keywordLocation: `${s}/contains`,
				error: "Array is empty. It must contain at least one item matching the schema."
			});
			else if (P !== void 0 && t < P) J.push({
				instanceLocation: o,
				keyword: "minContains",
				keywordLocation: `${s}/minContains`,
				error: `Array has less items (${t}) than minContains (${P}).`
			});
			else {
				let l = `${s}/contains`, u = J.length, d = 0;
				for (let s = 0; s < t; s++) {
					let t = $(e[s], oe, n, r, i, a, `${o}/${s}`, l);
					t.valid ? (c[s] = !0, d++) : J.push(...t.errors);
				}
				d >= (P || 0) && (J.length = u), P === void 0 && d === 0 ? J.splice(u, 0, {
					instanceLocation: o,
					keyword: "contains",
					keywordLocation: l,
					error: "Array does not contain item matching schema."
				}) : P !== void 0 && d < P ? J.push({
					instanceLocation: o,
					keyword: "minContains",
					keywordLocation: `${s}/minContains`,
					error: `Array must contain at least ${P} items matching schema. Only ${d} items were found.`
				}) : F !== void 0 && d > F && J.push({
					instanceLocation: o,
					keyword: "maxContains",
					keywordLocation: `${s}/maxContains`,
					error: `Array may contain at most ${F} items matching schema. ${d} items were found.`
				});
			}
		}
		if (!u && N !== void 0) {
			let u = `${s}/unevaluatedItems`;
			for (; l < t; l++) {
				if (c[l]) continue;
				let t = $(e[l], N, n, r, i, a, `${o}/${l}`, u);
				c[l] = !0, t.valid || J.push({
					instanceLocation: o,
					keyword: "unevaluatedItems",
					keywordLocation: u,
					error: "Items did not match unevaluated items schema."
				}, ...t.errors);
			}
		}
		if (se) for (let n = 0; n < t; n++) {
			let r = e[n], i = typeof r == "object" && !!r;
			for (let a = 0; a < t; a++) {
				if (n === a) continue;
				let t = e[a];
				(r === t || i && typeof t == "object" && t && U(r, t)) && (J.push({
					instanceLocation: o,
					keyword: "uniqueItems",
					keywordLocation: `${s}/uniqueItems`,
					error: `Duplicate items at indexes ${n} and ${a}.`
				}), n = 2 ** 53 - 1, a = 2 ** 53 - 1);
			}
		}
	} else if (u === "number") n === "4" ? (R !== void 0 && (B === !0 && e <= R || e < R) && J.push({
		instanceLocation: o,
		keyword: "minimum",
		keywordLocation: `${s}/minimum`,
		error: `${e} is less than ${B ? "or equal to " : ""} ${R}.`
	}), z !== void 0 && (V === !0 && e >= z || e > z) && J.push({
		instanceLocation: o,
		keyword: "maximum",
		keywordLocation: `${s}/maximum`,
		error: `${e} is greater than ${V ? "or equal to " : ""} ${z}.`
	})) : (R !== void 0 && e < R && J.push({
		instanceLocation: o,
		keyword: "minimum",
		keywordLocation: `${s}/minimum`,
		error: `${e} is less than ${R}.`
	}), z !== void 0 && e > z && J.push({
		instanceLocation: o,
		keyword: "maximum",
		keywordLocation: `${s}/maximum`,
		error: `${e} is greater than ${z}.`
	}), B !== void 0 && e <= B && J.push({
		instanceLocation: o,
		keyword: "exclusiveMinimum",
		keywordLocation: `${s}/exclusiveMinimum`,
		error: `${e} is less than ${B}.`
	}), V !== void 0 && e >= V && J.push({
		instanceLocation: o,
		keyword: "exclusiveMaximum",
		keywordLocation: `${s}/exclusiveMaximum`,
		error: `${e} is greater than or equal to ${V}.`
	})), H !== void 0 && (He(e, H) || J.push({
		instanceLocation: o,
		keyword: "multipleOf",
		keywordLocation: `${s}/multipleOf`,
		error: `${e} is not a multiple of ${H}.`
	}));
	else if (u === "string") {
		let t = G === void 0 && K === void 0 ? 0 : Be(e);
		G !== void 0 && t < G && J.push({
			instanceLocation: o,
			keyword: "minLength",
			keywordLocation: `${s}/minLength`,
			error: `String is too short (${t} < ${G}).`
		}), K !== void 0 && t > K && J.push({
			instanceLocation: o,
			keyword: "maxLength",
			keywordLocation: `${s}/maxLength`,
			error: `String is too long (${t} > ${K}).`
		}), ce !== void 0 && !new RegExp(ce, "u").test(e) && J.push({
			instanceLocation: o,
			keyword: "pattern",
			keywordLocation: `${s}/pattern`,
			error: "String does not match pattern."
		}), S !== void 0 && ke[S] && !ke[S](e) && J.push({
			instanceLocation: o,
			keyword: "format",
			keywordLocation: `${s}/format`,
			error: `String does not match format "${S}".`
		});
	}
	return {
		valid: J.length === 0,
		errors: J
	};
}
// node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/validator.js
var Ue = class {
	schema;
	draft;
	shortCircuit;
	lookup;
	constructor(e, t = "2019-09", n = !0) {
		this.schema = e, this.draft = t, this.shortCircuit = n, this.lookup = X(e);
	}
	validate(e) {
		return $(e, this.schema, this.draft, this.lookup, this.shortCircuit);
	}
	addSchema(e, t) {
		t && (e = {
			...e,
			$id: t
		}), X(e, this.lookup);
	}
}, We = /* @__PURE__ */ new Set([
	"strong",
	"em",
	"strike",
	"underline",
	"subsup",
	"textColor",
	"backgroundColor"
]), Ge = /* @__PURE__ */ new Set([
	"listItem",
	"tableCell",
	"tableHeader"
]), Ke = /* @__PURE__ */ new Set([
	"text",
	"mention",
	"date",
	"status",
	"emoji",
	"hardBreak",
	"inlineCard",
	"placeholder",
	"inlineExtension",
	"mediaInline"
]), qe = /* @__PURE__ */ new Set([
	"neutral",
	"purple",
	"blue",
	"red",
	"yellow",
	"green"
]), Je = /* @__PURE__ */ new Set([
	"layoutSection",
	"bodiedExtension",
	"multiBodiedExtension",
	"syncBlock",
	"bodiedSyncBlock"
]);
function Ye(e) {
	if (!Array.isArray(e.marks)) return [];
	let t = [];
	for (let n of e.marks) a(n) && typeof n.type == "string" && t.push(n.type);
	return t;
}
function Xe(e, t, n) {
	typeof e.text == "string" && e.text.length === 0 && n.push({
		severity: "error",
		code: "adf:empty-text",
		path: `${t}/text`,
		message: "Text node cannot have an empty string (minLength: 1).",
		hint: "Remove empty text nodes or use an empty paragraph { type: 'paragraph' } for a blank spacer line (minLength: 1)."
	});
	let r = Ye(e);
	if (r.includes("code")) {
		let e = r.filter((e) => We.has(e));
		e.length > 0 && n.push({
			severity: "error",
			code: "adf:code-mark-conflict",
			path: `${t}/marks`,
			message: `Mark 'code' cannot be combined with ${e.join(", ")}.`,
			hint: "Use only 'code' (optionally with 'link' or 'annotation') and drop strong/em/strike/underline/subsup/textColor."
		});
	}
}
function Ze(e, t, n) {
	if (Array.isArray(e.marks) && e.marks.length > 0 && n.push({
		severity: "error",
		code: "adf:codeblock-marks",
		path: `${t}/marks`,
		message: "codeBlock cannot carry marks.",
		hint: "Remove the marks array from codeBlock."
	}), Array.isArray(e.content)) for (let r = 0; r < e.content.length; r += 1) {
		let i = e.content[r];
		a(i) && Array.isArray(i.marks) && i.marks.length > 0 && n.push({
			severity: "error",
			code: "adf:codeblock-marks",
			path: `${t}/content/${r}/marks`,
			message: "Text nodes inside codeBlock cannot carry marks.",
			hint: "Remove all marks (such as strong, link, or textColor) from text inside codeBlock."
		});
	}
}
function Qe(e, t, n) {
	if (Ge.has(e.type) && Array.isArray(e.content)) for (let r = 0; r < e.content.length; r += 1) {
		let i = e.content[r];
		o(i) && Ke.has(i.type) && n.push({
			severity: "error",
			code: "adf:raw-text-in-container",
			path: `${t}/content/${r}`,
			message: `Inline node '${i.type}' cannot appear directly inside '${e.type}'.`,
			hint: `Wrap '${i.type}' in a block node such as { type: 'paragraph', content: [...] } inside ${e.type}.`
		});
	}
}
function $e(e, t, n) {
	let r = (a(e.attrs) ? e.attrs : void 0)?.timestamp;
	typeof r == "string" && /^\d+$/.test(r) || n.push({
		severity: "error",
		code: "adf:date-timestamp-format",
		path: `${t}/attrs/timestamp`,
		message: `date.attrs.timestamp must be a UTC epoch millisecond string (got ${JSON.stringify(r)}).`,
		hint: "Convert dates with String(Date.UTC(year, monthIndex, day)), for example '1797724800000'."
	});
}
function et(e, t, n) {
	let r = (a(e.attrs) ? e.attrs : void 0)?.color;
	typeof r == "string" && qe.has(r) || n.push({
		severity: "error",
		code: "adf:status-invalid-color",
		path: `${t}/attrs/color`,
		message: `Invalid status.attrs.color ${JSON.stringify(r)}.`,
		hint: "Use one of: neutral, purple, blue, red, yellow, green."
	});
}
function tt(e, t, n, r) {
	if (e.type === "text" ? Xe(e, t, r) : e.type === "codeBlock" ? Ze(e, t, r) : e.type === "date" ? $e(e, t, r) : e.type === "status" && et(e, t, r), n.insideTableCell && e.type === "expand" && r.push({
		severity: "error",
		code: "adf:expand-in-table-cell",
		path: t,
		message: "Node 'expand' is not allowed inside tableCell or tableHeader.",
		hint: "Use 'nestedExpand' instead of 'expand' inside table cells."
	}), Je.has(e.type) && r.push({
		severity: "warning",
		code: "adf:confluence-stage0-node",
		path: t,
		message: `Node '${e.type}' is a Confluence or stage-0 ADF node and may be rejected by Jira Cloud REST v3.`,
		hint: "Prefer standard Jira block nodes (paragraph, panel, table, expand) for Jira issue descriptions and comments."
	}), Qe(e, t, r), !Array.isArray(e.content)) return;
	let i = { insideTableCell: n.insideTableCell || e.type === "tableCell" || e.type === "tableHeader" };
	for (let n = 0; n < e.content.length; n += 1) {
		let a = e.content[n];
		o(a) && tt(a, `${t}/content/${n}`, i, r);
	}
}
function nt(e) {
	if (!o(e)) return [];
	let t = [];
	return tt(e, "#", { insideTableCell: !1 }, t), t;
}
var rt = {
	$ref: "#/definitions/doc_node",
	description: "Schema for Atlassian Document Format.",
	$schema: "http://json-schema.org/draft-04/schema#",
	definitions: /* @__PURE__ */ JSON.parse("{\"alignment_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"alignment\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"align\":{\"enum\":[\"center\",\"end\"]}},\"required\":[\"align\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"annotation_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"annotation\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"id\":{\"type\":\"string\"},\"annotationType\":{\"enum\":[\"inlineComment\"]}},\"required\":[\"id\",\"annotationType\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"backgroundColor_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"backgroundColor\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"color\":{\"pattern\":\"^#[0-9a-fA-F]{6}$\",\"type\":\"string\"}},\"required\":[\"color\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"block_content\":{\"anyOf\":[{\"$ref\":\"#/definitions/blockCard_node\"},{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_alignment_node\"},{\"$ref\":\"#/definitions/paragraph_with_indentation_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/heading_with_alignment_node\"},{\"$ref\":\"#/definitions/heading_with_indentation_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/panel_node\"},{\"$ref\":\"#/definitions/blockquote_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"},{\"$ref\":\"#/definitions/embedCard_node\"},{\"$ref\":\"#/definitions/table_node\"},{\"$ref\":\"#/definitions/expand_node\"},{\"$ref\":\"#/definitions/bodiedExtension_with_marks_node\"}]},\"blockCard_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"blockCard\"]},\"attrs\":{\"anyOf\":[{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"},\"url\":{\"type\":\"string\"},\"datasource\":{\"type\":\"object\",\"additionalProperties\":false,\"properties\":{\"id\":{\"type\":\"string\"},\"parameters\":{},\"views\":{\"items\":{\"type\":\"object\",\"properties\":{\"properties\":{},\"type\":{\"type\":\"string\"}},\"required\":[\"type\"],\"additionalProperties\":false},\"minItems\":1,\"type\":\"array\"}},\"required\":[\"id\",\"parameters\",\"views\"]},\"width\":{\"type\":\"number\"},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"center\",\"wrap-right\",\"wrap-left\",\"align-end\",\"align-start\"]}},\"required\":[\"datasource\"],\"additionalProperties\":false},{\"type\":\"object\",\"properties\":{\"url\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"url\"],\"additionalProperties\":false},{\"type\":\"object\",\"properties\":{\"data\":{},\"localId\":{\"type\":\"string\"}},\"required\":[\"data\"],\"additionalProperties\":false}]}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"blockquote_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"blockquote\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"blockTaskItem_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"blockTaskItem\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"},\"state\":{\"enum\":[\"TODO\",\"DONE\"]}},\"required\":[\"localId\",\"state\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":[{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_font_size_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]},{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_font_size_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]}],\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"bodiedExtension_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"bodiedExtension\"]},\"marks\":{\"type\":\"array\"},\"attrs\":{\"type\":\"object\",\"properties\":{\"extensionKey\":{\"minLength\":1,\"type\":\"string\"},\"extensionType\":{\"minLength\":1,\"type\":\"string\"},\"parameters\":{},\"text\":{\"type\":\"string\"},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"default\"]},\"localId\":{\"minLength\":1,\"type\":\"string\"}},\"required\":[\"extensionKey\",\"extensionType\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/non_nestable_block_content\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"bodiedExtension_with_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/bodiedExtension_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/dataConsumer_mark\"},{\"$ref\":\"#/definitions/fragment_mark\"}]}}},\"additionalProperties\":true}]},\"bodiedSyncBlock_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"bodiedSyncBlock\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/breakout_mark\"}},\"attrs\":{\"type\":\"object\",\"properties\":{\"resourceId\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"resourceId\",\"localId\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_node\"},{\"$ref\":\"#/definitions/paragraph_with_alignment_node\"},{\"$ref\":\"#/definitions/paragraph_with_indentation_node\"},{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/blockCard_node\"},{\"$ref\":\"#/definitions/blockquote_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/embedCard_node\"},{\"$ref\":\"#/definitions/expand_node\"},{\"$ref\":\"#/definitions/heading_node\"},{\"$ref\":\"#/definitions/heading_with_alignment_node\"},{\"$ref\":\"#/definitions/heading_with_indentation_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/layoutSection_node\"},{\"$ref\":\"#/definitions/layoutSection_full_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/mediaSingle_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/panel_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/table_node\"},{\"$ref\":\"#/definitions/taskList_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"border_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"border\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"size\":{\"type\":\"number\",\"minimum\":1,\"maximum\":3},\"color\":{\"pattern\":\"^#[0-9a-fA-F]{8}$|^#[0-9a-fA-F]{6}$\",\"type\":\"string\"}},\"required\":[\"size\",\"color\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"breakout_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"breakout\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"mode\":{\"enum\":[\"wide\",\"full-width\"]},\"width\":{\"type\":\"number\"}},\"required\":[\"mode\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"bulletList_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"bulletList\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/listItem_node\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"caption_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"caption\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/hardBreak_node\"},{\"$ref\":\"#/definitions/mention_node\"},{\"$ref\":\"#/definitions/emoji_node\"},{\"$ref\":\"#/definitions/date_node\"},{\"$ref\":\"#/definitions/placeholder_node\"},{\"$ref\":\"#/definitions/inlineCard_node\"},{\"$ref\":\"#/definitions/status_node\"},{\"$ref\":\"#/definitions/formatted_text_inline_node\"},{\"$ref\":\"#/definitions/code_inline_node\"}]}}},\"additionalProperties\":false,\"required\":[\"type\"]},\"code_inline_node\":{\"allOf\":[{\"$ref\":\"#/definitions/text_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/code_mark\"},{\"$ref\":\"#/definitions/link_mark\"},{\"$ref\":\"#/definitions/annotation_mark\"}]}}},\"additionalProperties\":true}]},\"code_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"code\"]}},\"required\":[\"type\"],\"additionalProperties\":false},\"codeBlock_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"codeBlock\"]},\"marks\":{\"type\":\"array\",\"maxItems\":0},\"attrs\":{\"type\":\"object\",\"properties\":{\"language\":{\"type\":\"string\"},\"uniqueId\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"},\"wrap\":{\"type\":\"boolean\"},\"hideLineNumbers\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/text_with_no_marks_node\"}}},\"additionalProperties\":false,\"required\":[\"type\"]},\"codeBlock_root_only_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"codeBlock\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/breakout_mark\"}},\"attrs\":{\"type\":\"object\",\"properties\":{\"language\":{\"type\":\"string\"},\"uniqueId\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"},\"wrap\":{\"type\":\"boolean\"},\"hideLineNumbers\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/text_with_no_marks_node\"}}},\"additionalProperties\":false,\"required\":[\"type\"]},\"dataConsumer_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"dataConsumer\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"sources\":{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1}},\"required\":[\"sources\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"date_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"date\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"timestamp\":{\"minLength\":1,\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"timestamp\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"decisionItem_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"decisionItem\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"},\"state\":{\"type\":\"string\"}},\"required\":[\"localId\",\"state\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/inline_node\"}}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"decisionList_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"decisionList\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"required\":[\"localId\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/decisionItem_node\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"doc_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"doc\"]},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/blockCard_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/paragraph_with_alignment_node\"},{\"$ref\":\"#/definitions/paragraph_with_indentation_node\"},{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/blockquote_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/embedCard_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"},{\"$ref\":\"#/definitions/heading_with_indentation_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/heading_with_alignment_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/panel_node\"},{\"$ref\":\"#/definitions/table_node\"},{\"$ref\":\"#/definitions/bodiedExtension_with_marks_node\"},{\"$ref\":\"#/definitions/expand_node\"},{\"$ref\":\"#/definitions/codeBlock_root_only_node\"},{\"$ref\":\"#/definitions/layoutSection_full_node\"},{\"$ref\":\"#/definitions/expand_root_only_node\"},{\"$ref\":\"#/definitions/syncBlock_node\"},{\"$ref\":\"#/definitions/bodiedSyncBlock_node\"}]}},\"version\":{\"enum\":[1]}},\"additionalProperties\":false,\"required\":[\"version\",\"type\",\"content\"]},\"em_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"em\"]}},\"required\":[\"type\"],\"additionalProperties\":false},\"embedCard_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"embedCard\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"url\":{\"type\":\"string\"},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"center\",\"wrap-right\",\"wrap-left\",\"align-end\",\"align-start\"]},\"width\":{\"type\":\"number\",\"maximum\":100,\"minimum\":0},\"originalHeight\":{\"type\":\"number\"},\"originalWidth\":{\"type\":\"number\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"url\",\"layout\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"emoji_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"emoji\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"shortName\":{\"type\":\"string\"},\"id\":{\"type\":\"string\"},\"text\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"shortName\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"expand_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"expand\"]},\"marks\":{\"type\":\"array\",\"maxItems\":0},\"attrs\":{\"type\":\"object\",\"properties\":{\"title\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/non_nestable_block_content\"},{\"$ref\":\"#/definitions/nestedExpand_with_no_marks_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"expand_root_only_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"expand\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/breakout_mark\"}},\"attrs\":{\"type\":\"object\",\"properties\":{\"title\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/non_nestable_block_content\"},{\"$ref\":\"#/definitions/nestedExpand_with_no_marks_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"extension_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"extension\"]},\"marks\":{\"type\":\"array\"},\"attrs\":{\"type\":\"object\",\"properties\":{\"extensionKey\":{\"minLength\":1,\"type\":\"string\"},\"extensionType\":{\"minLength\":1,\"type\":\"string\"},\"parameters\":{},\"text\":{\"type\":\"string\"},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"default\"]},\"localId\":{\"minLength\":1,\"type\":\"string\"}},\"required\":[\"extensionKey\",\"extensionType\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"extension_with_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/extension_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/dataConsumer_mark\"},{\"$ref\":\"#/definitions/fragment_mark\"}]}}},\"additionalProperties\":true}]},\"fontSize_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"fontSize\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"fontSize\":{\"enum\":[\"small\"]}},\"required\":[\"fontSize\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"formatted_text_inline_node\":{\"allOf\":[{\"$ref\":\"#/definitions/text_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/link_mark\"},{\"$ref\":\"#/definitions/em_mark\"},{\"$ref\":\"#/definitions/strong_mark\"},{\"$ref\":\"#/definitions/strike_mark\"},{\"$ref\":\"#/definitions/subsup_mark\"},{\"$ref\":\"#/definitions/underline_mark\"},{\"$ref\":\"#/definitions/textColor_mark\"},{\"$ref\":\"#/definitions/annotation_mark\"},{\"$ref\":\"#/definitions/backgroundColor_mark\"}]}}},\"additionalProperties\":true}]},\"fragment_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"fragment\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"minLength\":1,\"type\":\"string\"},\"name\":{\"type\":\"string\"}},\"required\":[\"localId\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"hardBreak_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"hardBreak\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"text\":{\"enum\":[\"\\n\"]},\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\"]},\"heading_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"heading\"]},\"marks\":{\"type\":\"array\"},\"attrs\":{\"type\":\"object\",\"properties\":{\"level\":{\"type\":\"number\",\"minimum\":1,\"maximum\":6},\"localId\":{\"type\":\"string\"}},\"required\":[\"level\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/inline_node\"}}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"heading_with_alignment_node\":{\"allOf\":[{\"$ref\":\"#/definitions/heading_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/alignment_mark\"}}},\"additionalProperties\":true}]},\"heading_with_indentation_node\":{\"allOf\":[{\"$ref\":\"#/definitions/heading_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/indentation_mark\"}}},\"additionalProperties\":true}]},\"heading_with_no_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/heading_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"maxItems\":0}},\"additionalProperties\":true}]},\"indentation_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"indentation\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"level\":{\"type\":\"number\",\"minimum\":1,\"maximum\":6}},\"required\":[\"level\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"inline_node\":{\"anyOf\":[{\"$ref\":\"#/definitions/formatted_text_inline_node\"},{\"$ref\":\"#/definitions/code_inline_node\"},{\"$ref\":\"#/definitions/date_node\"},{\"$ref\":\"#/definitions/emoji_node\"},{\"$ref\":\"#/definitions/hardBreak_node\"},{\"$ref\":\"#/definitions/inlineCard_node\"},{\"$ref\":\"#/definitions/mention_node\"},{\"$ref\":\"#/definitions/placeholder_node\"},{\"$ref\":\"#/definitions/status_node\"},{\"$ref\":\"#/definitions/inlineExtension_with_marks_node\"},{\"$ref\":\"#/definitions/mediaInline_node\"}]},\"inlineCard_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"inlineCard\"]},\"attrs\":{\"anyOf\":[{\"type\":\"object\",\"properties\":{\"url\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"url\"],\"additionalProperties\":false},{\"type\":\"object\",\"properties\":{\"data\":{},\"localId\":{\"type\":\"string\"}},\"required\":[\"data\"],\"additionalProperties\":false}]}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"inlineExtension_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"inlineExtension\"]},\"marks\":{\"type\":\"array\"},\"attrs\":{\"type\":\"object\",\"properties\":{\"extensionKey\":{\"minLength\":1,\"type\":\"string\"},\"extensionType\":{\"minLength\":1,\"type\":\"string\"},\"parameters\":{},\"text\":{\"type\":\"string\"},\"localId\":{\"minLength\":1,\"type\":\"string\"}},\"required\":[\"extensionKey\",\"extensionType\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"inlineExtension_with_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/inlineExtension_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/dataConsumer_mark\"},{\"$ref\":\"#/definitions/fragment_mark\"}]}}},\"additionalProperties\":true}]},\"layoutColumn_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"layoutColumn\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"width\":{\"type\":\"number\",\"minimum\":0,\"maximum\":100},\"localId\":{\"type\":\"string\"},\"valign\":{\"enum\":[\"top\",\"middle\",\"bottom\"]}},\"required\":[\"width\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/block_content\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"layoutSection_full_node\":{\"allOf\":[{\"$ref\":\"#/definitions/layoutSection_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/breakout_mark\"}},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/layoutColumn_node\"},\"minItems\":2,\"maxItems\":3}},\"required\":[\"content\"],\"additionalProperties\":true}]},\"layoutSection_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"layoutSection\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/breakout_mark\"}},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/layoutColumn_node\"}}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"link_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"link\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"href\":{\"type\":\"string\"},\"title\":{\"type\":\"string\"},\"id\":{\"type\":\"string\"},\"collection\":{\"type\":\"string\"},\"occurrenceKey\":{\"type\":\"string\"}},\"required\":[\"href\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"listItem_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"listItem\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_font_size_node\"},{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"media_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"media\"]},\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/dataConsumer_mark\"},{\"$ref\":\"#/definitions/link_mark\"},{\"$ref\":\"#/definitions/annotation_mark\"},{\"$ref\":\"#/definitions/border_mark\"}]}},\"attrs\":{\"anyOf\":[{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"link\",\"file\"]},\"localId\":{\"type\":\"string\"},\"id\":{\"minLength\":1,\"type\":\"string\"},\"alt\":{\"type\":\"string\"},\"collection\":{\"type\":\"string\"},\"height\":{\"type\":\"number\"},\"occurrenceKey\":{\"minLength\":1,\"type\":\"string\"},\"width\":{\"type\":\"number\"}},\"required\":[\"type\",\"id\",\"collection\"],\"additionalProperties\":false},{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"external\"]},\"localId\":{\"type\":\"string\"},\"alt\":{\"type\":\"string\"},\"height\":{\"type\":\"number\"},\"width\":{\"type\":\"number\"},\"url\":{\"type\":\"string\"}},\"required\":[\"type\",\"url\"],\"additionalProperties\":false}]}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"mediaGroup_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"mediaGroup\"]},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/media_node\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"mediaInline_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"mediaInline\"]},\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/dataConsumer_mark\"},{\"$ref\":\"#/definitions/link_mark\"},{\"$ref\":\"#/definitions/annotation_mark\"},{\"$ref\":\"#/definitions/border_mark\"}]}},\"attrs\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"link\",\"file\",\"image\"]},\"localId\":{\"type\":\"string\"},\"id\":{\"minLength\":1,\"type\":\"string\"},\"alt\":{\"type\":\"string\"},\"collection\":{\"type\":\"string\"},\"occurrenceKey\":{\"minLength\":1,\"type\":\"string\"},\"width\":{\"type\":\"number\"},\"height\":{\"type\":\"number\"},\"data\":{}},\"required\":[\"id\",\"collection\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"mediaSingle_caption_node\":{\"allOf\":[{\"$ref\":\"#/definitions/mediaSingle_node\"},{\"type\":\"object\",\"properties\":{\"content\":{\"type\":\"array\",\"items\":[{\"$ref\":\"#/definitions/media_node\"},{\"$ref\":\"#/definitions/caption_node\"}],\"minItems\":1,\"maxItems\":2}},\"required\":[\"content\"],\"additionalProperties\":true}]},\"mediaSingle_full_node\":{\"allOf\":[{\"$ref\":\"#/definitions/mediaSingle_node\"},{\"type\":\"object\",\"properties\":{\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/media_node\"},\"minItems\":1,\"maxItems\":1}},\"required\":[\"content\"],\"additionalProperties\":true}]},\"mediaSingle_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"mediaSingle\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/link_mark\"}},\"attrs\":{\"anyOf\":[{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"},\"width\":{\"type\":\"number\",\"minimum\":0,\"maximum\":100},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"center\",\"wrap-right\",\"wrap-left\",\"align-end\",\"align-start\"]},\"widthType\":{\"enum\":[\"percentage\"]}},\"required\":[\"layout\"],\"additionalProperties\":false},{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"},\"width\":{\"type\":\"number\",\"minimum\":0},\"widthType\":{\"enum\":[\"pixel\"]},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"center\",\"wrap-right\",\"wrap-left\",\"align-end\",\"align-start\"]}},\"required\":[\"width\",\"widthType\",\"layout\"],\"additionalProperties\":false}]}},\"additionalProperties\":true,\"required\":[\"type\"]},\"mention_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"mention\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"id\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"},\"text\":{\"type\":\"string\"},\"accessLevel\":{\"type\":\"string\"},\"userType\":{\"enum\":[\"DEFAULT\",\"SPECIAL\",\"APP\"]}},\"required\":[\"id\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"nestedExpand_content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_font_size_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/panel_node\"},{\"$ref\":\"#/definitions/blockquote_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]},\"minItems\":1},\"nestedExpand_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"nestedExpand\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"title\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"$ref\":\"#/definitions/nestedExpand_content\"}},\"additionalProperties\":false,\"required\":[\"type\",\"content\",\"attrs\"]},\"nestedExpand_with_no_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/nestedExpand_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"maxItems\":0}},\"additionalProperties\":true}]},\"non_nestable_block_content\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_font_size_node\"},{\"$ref\":\"#/definitions/panel_node\"},{\"$ref\":\"#/definitions/blockquote_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/table_node\"},{\"$ref\":\"#/definitions/blockCard_node\"},{\"$ref\":\"#/definitions/embedCard_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]},\"orderedList_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"orderedList\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"order\":{\"type\":\"number\",\"minimum\":0},\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/listItem_node\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"panel_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"panel\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"panelType\":{\"enum\":[\"info\",\"note\",\"tip\",\"warning\",\"error\",\"success\",\"custom\"]},\"panelIcon\":{\"type\":\"string\"},\"panelIconId\":{\"type\":\"string\"},\"panelIconText\":{\"type\":\"string\"},\"panelColor\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"panelType\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_font_size_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/blockCard_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"paragraph_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"paragraph\"]},\"marks\":{\"type\":\"array\"},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/inline_node\"}}},\"additionalProperties\":false,\"required\":[\"type\"]},\"paragraph_with_alignment_node\":{\"allOf\":[{\"$ref\":\"#/definitions/paragraph_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/fontSize_mark\"},{\"$ref\":\"#/definitions/alignment_mark\"}]}}},\"additionalProperties\":true}]},\"paragraph_with_font_size_node\":{\"allOf\":[{\"$ref\":\"#/definitions/paragraph_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/fontSize_mark\"}}},\"additionalProperties\":true}]},\"paragraph_with_indentation_node\":{\"allOf\":[{\"$ref\":\"#/definitions/paragraph_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/fontSize_mark\"},{\"$ref\":\"#/definitions/indentation_mark\"}]}}},\"additionalProperties\":true}]},\"paragraph_with_no_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/paragraph_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"maxItems\":0}},\"additionalProperties\":true}]},\"placeholder_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"placeholder\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"text\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"text\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"rule_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"rule\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\"]},\"status_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"status\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"text\":{\"minLength\":1,\"type\":\"string\"},\"color\":{\"type\":\"string\",\"pattern\":\"^(neutral|purple|blue|red|yellow|green|#[0-9a-fA-F]{6})$\"},\"localId\":{\"type\":\"string\"},\"style\":{\"type\":\"string\"}},\"required\":[\"text\",\"color\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"strike_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"strike\"]}},\"required\":[\"type\"],\"additionalProperties\":false},\"strong_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"strong\"]}},\"required\":[\"type\"],\"additionalProperties\":false},\"subsup_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"subsup\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"sub\",\"sup\"]}},\"required\":[\"type\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"syncBlock_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"syncBlock\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/breakout_mark\"}},\"attrs\":{\"type\":\"object\",\"properties\":{\"resourceId\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"}},\"required\":[\"resourceId\",\"localId\"],\"additionalProperties\":false}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"table_cell_content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/paragraph_with_no_marks_node\"},{\"$ref\":\"#/definitions/paragraph_with_alignment_node\"},{\"$ref\":\"#/definitions/panel_node\"},{\"$ref\":\"#/definitions/blockquote_node\"},{\"$ref\":\"#/definitions/orderedList_node\"},{\"$ref\":\"#/definitions/bulletList_node\"},{\"$ref\":\"#/definitions/rule_node\"},{\"$ref\":\"#/definitions/heading_with_no_marks_node\"},{\"$ref\":\"#/definitions/heading_with_alignment_node\"},{\"$ref\":\"#/definitions/heading_with_indentation_node\"},{\"$ref\":\"#/definitions/codeBlock_node\"},{\"$ref\":\"#/definitions/mediaSingle_caption_node\"},{\"$ref\":\"#/definitions/mediaSingle_full_node\"},{\"$ref\":\"#/definitions/mediaGroup_node\"},{\"$ref\":\"#/definitions/decisionList_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/blockCard_node\"},{\"$ref\":\"#/definitions/embedCard_node\"},{\"$ref\":\"#/definitions/extension_with_marks_node\"},{\"$ref\":\"#/definitions/nestedExpand_with_no_marks_node\"}]},\"minItems\":1},\"table_cell_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"tableCell\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"colspan\":{\"type\":\"number\"},\"rowspan\":{\"type\":\"number\"},\"colwidth\":{\"type\":\"array\",\"items\":{\"type\":\"number\"}},\"background\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"},\"valign\":{\"enum\":[\"top\",\"middle\",\"bottom\"]}},\"additionalProperties\":false},\"content\":{\"$ref\":\"#/definitions/table_cell_content\"}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"table_header_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"tableHeader\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"colspan\":{\"type\":\"number\"},\"rowspan\":{\"type\":\"number\"},\"colwidth\":{\"type\":\"array\",\"items\":{\"type\":\"number\"}},\"background\":{\"type\":\"string\"},\"localId\":{\"type\":\"string\"},\"valign\":{\"enum\":[\"top\",\"middle\",\"bottom\"]}},\"additionalProperties\":false},\"content\":{\"$ref\":\"#/definitions/table_cell_content\"}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"table_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"table\"]},\"marks\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/fragment_mark\"}},\"attrs\":{\"type\":\"object\",\"properties\":{\"displayMode\":{\"enum\":[\"default\",\"fixed\"]},\"isNumberColumnEnabled\":{\"type\":\"boolean\"},\"layout\":{\"enum\":[\"wide\",\"full-width\",\"center\",\"align-end\",\"align-start\",\"default\"]},\"localId\":{\"type\":\"string\",\"minLength\":1},\"width\":{\"type\":\"number\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/table_row_node\"},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"table_row_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"tableRow\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/table_cell_node\"},{\"$ref\":\"#/definitions/table_header_node\"}]}}},\"additionalProperties\":false,\"required\":[\"type\",\"content\"]},\"taskItem_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"taskItem\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"},\"state\":{\"enum\":[\"TODO\",\"DONE\"]}},\"required\":[\"localId\",\"state\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/inline_node\"}}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\"]},\"taskList_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"taskList\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"localId\":{\"type\":\"string\"}},\"required\":[\"localId\"],\"additionalProperties\":false},\"content\":{\"type\":\"array\",\"items\":{\"anyOf\":[{\"$ref\":\"#/definitions/taskItem_node\"},{\"$ref\":\"#/definitions/taskList_node\"},{\"$ref\":\"#/definitions/blockTaskItem_node\"}]},\"minItems\":1}},\"additionalProperties\":false,\"required\":[\"type\",\"attrs\",\"content\"]},\"text_node\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"text\"]},\"marks\":{\"type\":\"array\"},\"text\":{\"minLength\":1,\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"type\",\"text\"]},\"text_with_no_marks_node\":{\"allOf\":[{\"$ref\":\"#/definitions/text_node\"},{\"type\":\"object\",\"properties\":{\"marks\":{\"type\":\"array\",\"maxItems\":0}},\"additionalProperties\":true}]},\"textColor_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"textColor\"]},\"attrs\":{\"type\":\"object\",\"properties\":{\"color\":{\"type\":\"string\",\"pattern\":\"^#[0-9a-fA-F]{6}$\"}},\"required\":[\"color\"],\"additionalProperties\":false}},\"required\":[\"type\",\"attrs\"],\"additionalProperties\":false},\"underline_mark\":{\"type\":\"object\",\"properties\":{\"type\":{\"enum\":[\"underline\"]}},\"required\":[\"type\"],\"additionalProperties\":false}}")
}, it = /* @__PURE__ */ new Set([
	"$ref",
	"anyOf",
	"allOf",
	"properties",
	"items"
]);
function at() {
	let { $schema: e, ...t } = rt;
	return t;
}
var ot = new Ue(at(), "4");
function st(e) {
	let t = /* @__PURE__ */ new Set();
	for (let n of e) if (n.keyword === "enum" && n.instanceLocation.endsWith("/type")) {
		let e = n.keywordLocation.replace(/\/properties\/type\/enum$/, "");
		t.add(e);
		let r = e.lastIndexOf("/allOf/");
		r !== -1 && t.add(e.slice(0, r));
	}
	return [...t];
}
function ct(e, t) {
	return t.some((t) => e.startsWith(t));
}
function lt(e, t) {
	return t.some((t) => e === t.path || t.path.startsWith(`${e}/`) || e.startsWith(`${t.path}/`));
}
function ut(e, t) {
	let n = st(e), r = /* @__PURE__ */ new Set(), i = [];
	for (let a of e) {
		if (it.has(a.keyword) || ct(a.keywordLocation, n) || lt(a.instanceLocation, t)) continue;
		let e = `${a.instanceLocation}|${a.keyword}|${a.error}`;
		r.has(e) || (r.add(e), i.push({
			severity: "error",
			code: `schema:${a.keyword}`,
			path: a.instanceLocation,
			message: a.error
		}));
	}
	if (i.length === 0 && t.length === 0 && e.length > 0) {
		let t = e.find((e) => e.keyword === "anyOf") ?? e[0];
		t && i.push({
			severity: "error",
			code: `schema:${t.keyword}`,
			path: t.instanceLocation,
			message: t.error
		});
	}
	return i;
}
function dt(e) {
	let t = ot.validate(e), n = nt(e), r = n.filter((e) => e.severity === "error"), i = n.filter((e) => e.severity === "warning"), a = [...r];
	return t.valid || a.push(...ut(t.errors, r)), {
		valid: a.length === 0,
		errors: a,
		warnings: i
	};
}
// scripts/adf/adf-cli.ts
var ft = "Usage:\n  node adf-cli.mjs validate [file.json] [--json]\n  node adf-cli.mjs export [file.json] --format <text|markdown|html>\n  node adf-cli.mjs --help";
function pt(t) {
	let n = e(t || 0, "utf8");
	return JSON.parse(n);
}
function mt(e) {
	return a(e) && e.type === "doc";
}
function ht(e) {
	return e === "text" || e === "markdown" || e === "html";
}
function gt(e, t) {
	switch (t) {
		case "text": return H(e);
		case "markdown": return oe(e);
		case "html": return re(e);
	}
}
function _t(e) {
	let t, n;
	for (let r = 0; r < e.length; r += 1) {
		let i = e[r];
		if (i !== void 0) {
			if (i === "--format") n = e[r + 1], r += 1;
			else if (i.startsWith("--format=")) n = i.slice(9);
			else {
				if (i.startsWith("-") || t !== void 0) return;
				t = i;
			}
		}
	}
	return ht(n) ? {
		filePath: t,
		format: n
	} : void 0;
}
function vt(e) {
	let t, n = !1;
	for (let r of e) if (r === "--json") n = !0;
	else {
		if (r.startsWith("-") || t !== void 0) return;
		t = r;
	}
	return {
		filePath: t,
		json: n
	};
}
function yt(e) {
	for (let t of e.warnings) process.stderr.write(`Warning [${t.code}] ${t.path}: ${t.message}${t.hint ? ` (${t.hint})` : ""}\n`);
	if (e.valid) process.stdout.write("Valid ADF v1 document.\n");
	else for (let t of e.errors) process.stderr.write(`Error [${t.code}] ${t.path}: ${t.message}${t.hint ? ` (${t.hint})` : ""}\n`);
}
function bt(e) {
	let t = _t(e);
	if (!t) return process.stderr.write(`${ft}\n`), 1;
	try {
		let e = pt(t.filePath);
		return mt(e) ? (process.stdout.write(`${gt(e, t.format)}\n`), 0) : (process.stderr.write("Error: Input must be an ADF JSON object with type \"doc\".\n"), 1);
	} catch (e) {
		return process.stderr.write(`Error: ${e instanceof Error ? e.message : String(e)}\n`), 1;
	}
}
function xt(e) {
	let t = vt(e);
	if (!t) return process.stderr.write(`${ft}\n`), 1;
	try {
		let e = dt(pt(t.filePath));
		return t.json ? process.stdout.write(`${JSON.stringify(e, null, 2)}\n`) : yt(e), +!e.valid;
	} catch (e) {
		return process.stderr.write(`Error: ${e instanceof Error ? e.message : String(e)}\n`), 1;
	}
}
async function St(e) {
	if (e.includes("--help") || e.includes("-h")) return process.stdout.write(`${ft}\n`), 0;
	let t = e[0];
	return t === "export" ? bt(e.slice(1)) : xt(t === "validate" ? e.slice(1) : e);
}
process.argv[1] && import.meta.url === n(t(process.argv[1])).href && St(process.argv.slice(2)).then((e) => {
	process.exitCode = e;
}, (e) => {
	process.stderr.write(`Error: ${e instanceof Error ? e.message : String(e)}\n`), process.exitCode = 1;
});
export { St as runCli };
