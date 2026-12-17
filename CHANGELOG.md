# Changelog

## [0.1.1](https://github.com/jatkeshave/jira-codemode-mcp/compare/jira-codemode-mcp-v0.1.0...jira-codemode-mcp-v0.1.1) (2026-12-17)


### Features

* **cli:** add npx/pnx stdio and http CLI, --doctor diagnostics, and Cloudflare Worker entry ([468b8e8](https://github.com/jatkeshave/jira-codemode-mcp/commit/468b8e888d024285359852b62b6321c67336b748))
* **jira:** add safe native .env loader, multi-mode auth, and SSRF-locked requester ([c7e3c26](https://github.com/jatkeshave/jira-codemode-mcp/commit/c7e3c2682025658a9a12eafd4fe98c9ce7f2733e))
* **mcp:** wire @cloudflare/codemode openApiMcpServer with Jira OAS3 instructions ([6dac68a](https://github.com/jatkeshave/jira-codemode-mcp/commit/6dac68a0e3ddd4cf8502589a8cf5aff0b6e776b1))
* **sandbox:** add Node --permission isolated subprocess executor for Code Mode ([1b50f9b](https://github.com/jatkeshave/jira-codemode-mcp/commit/1b50f9be9329e9ea757fd19854928914639a7820))
* **skills:** add jira-codemode-adf companion skill, CLI, and schema sync ([aa63cb2](https://github.com/jatkeshave/jira-codemode-mcp/commit/aa63cb29732d1c57ff28efdb90fc227d9b707cb8))
* **spec:** add multi-product Jira OAS3 compactor, ref namespacer, and bundled specs ([4b18c32](https://github.com/jatkeshave/jira-codemode-mcp/commit/4b18c32a57d622078586a6a40dad5acdaf55233e))


### Bug Fixes

* **cli:** return HTTP 400 on malformed request URLs in HTTP mode ([ec3587c](https://github.com/jatkeshave/jira-codemode-mcp/commit/ec3587c06bfc7df3ace1d465be0a1be251f4b2ff))
* **sandbox:** isolate VM intrinsics and base64 codecs from host realm ([b74847e](https://github.com/jatkeshave/jira-codemode-mcp/commit/b74847e9ff2dce3967bb2d678d858cd3b94b7e16))
