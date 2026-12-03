import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import * as z from "zod/v4";

const execFileAsync = promisify(execFile);

const HOST = process.env.SNIFFER_MCP_HOST || "127.0.0.1";
const PORT = Number(process.env.SNIFFER_MCP_PORT || "8765");
const GOBIE =
  process.env.GOBIE ||
  "/data/data/com.termux/files/home/.local/bin/gobie";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runGobie(args) {
  return execFileAsync(
    GOBIE,
    args.map(String),
    {
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
      env: process.env,
    }
  );
}

function commandOutput(stdout, stderr) {
  const out = stdout?.trimEnd() || "";
  const err = stderr?.trimEnd() || "";

  if (out) return out;
  if (err) return err;
  return "";
}

async function gobie(...args) {
  const isStatus = args[0] === "status";

  try {
    const { stdout, stderr } = await runGobie(args);
    return commandOutput(stdout, stderr);
  } catch (e) {
    const stdout = e?.stdout?.toString?.().trimEnd?.() || "";
    const stderr = e?.stderr?.toString?.().trimEnd?.() || "";

    // `gobie status` は down を exit 1 で表すが、MCP的には正常な状態値。
    if (isStatus) {
      const text = commandOutput(stdout, stderr);
      if (text) return text;
    }

    const combined = `${stdout}\n${stderr}`;
    const startupRace =
      combined.includes("CDPに接続できない") ||
      combined.includes("headless target が見つからない");

    // bridge直後はWebView target生成に数秒かかることがある。
    if (startupRace) {
      await sleep(3000);

      try {
        const retry = await runGobie(args);
        return commandOutput(retry.stdout, retry.stderr);
      } catch (retryError) {
        e = retryError;
      }
    }

    const retryStdout = e?.stdout?.toString?.().trimEnd?.() || "";
    const retryStderr = e?.stderr?.toString?.().trimEnd?.() || "";
    const message = [
      e?.message || String(e),
      retryStdout && `stdout:\n${retryStdout}`,
      retryStderr && `stderr:\n${retryStderr}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    throw new Error(message);
  }
}

function result(text) {
  return {
    content: [
      {
        type: "text",
        text: text || "(empty)",
      },
    ],
  };
}

function createServer() {
  const server = new McpServer(
    {
      name: "sniffer-browser",
      version: "0.1.0",
    },
    {
      instructions:
        "Controls the user's Sniffer Browser WebView through the existing gobie/CDP bridge. Prefer page_text before page_html. Browser state persists between calls.",
    }
  );

  server.registerTool(
    "browser_status",
    {
      title: "Browser status",
      description:
        "Use this when you need to check whether Sniffer Browser is running and reachable.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => result(await gobie("status"))
  );

  server.registerTool(
    "current_url",
    {
      title: "Current URL",
      description:
        "Use this when you need the URL currently open in Sniffer Browser.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => result(await gobie("url"))
  );

  server.registerTool(
    "page_text",
    {
      title: "Read page text",
      description:
        "Use this when you need the visible text of the current browser page. Prefer this before requesting full HTML.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => result(await gobie("text"))
  );

  server.registerTool(
    "page_html",
    {
      title: "Read page HTML",
      description:
        "Use this when visible page text is insufficient and you need the current DOM HTML.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => result(await gobie("html"))
  );

  server.registerTool(
    "navigate",
    {
      title: "Navigate browser",
      description:
        "Use this when you need Sniffer Browser to open a specific http or https URL.",
      inputSchema: z.object({
        url: z
          .string()
          .url()
          .refine(
            (v) => v.startsWith("http://") || v.startsWith("https://"),
            "Only http and https URLs are allowed"
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ url }) => result(await gobie("open", url))
  );

  server.registerTool(
    "browser_back",
    {
      title: "Browser back",
      description:
        "Use this when you need to go back one step in browser history.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async () => result(await gobie("back"))
  );

  server.registerTool(
    "browser_forward",
    {
      title: "Browser forward",
      description:
        "Use this when you need to go forward one step in browser history.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async () => result(await gobie("forward"))
  );

  server.registerTool(
    "click",
    {
      title: "Click page element",
      description:
        "Use this when you need to click an element in the current page using a CSS selector.",
      inputSchema: z.object({
        selector: z.string().min(1),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ selector }) => result(await gobie("click", selector))
  );

  server.registerTool(
    "fill",
    {
      title: "Fill page field",
      description:
        "Use this when you need to enter text into an input or textarea selected with CSS.",
      inputSchema: z.object({
        selector: z.string().min(1),
        value: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ selector, value }) =>
      result(await gobie("fill", selector, value))
  );

  server.registerTool(
    "evaluate_js",
    {
      title: "Evaluate JavaScript",
      description:
        "Use this when page inspection or interaction requires JavaScript in the current page. This can modify page state.",
      inputSchema: z.object({
        expression: z.string().min(1),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ expression }) =>
      result(await gobie("eval", expression))
  );

  return server;
}

const mcpHandler = createMcpHandler(createServer);
const nodeMcpHandler = toNodeHandler(mcpHandler);

const server = http.createServer(async (req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        service: "sniffer-browser-mcp",
      })
    );
    return;
  }

  if (req.url === "/mcp") {
    await nodeMcpHandler(req, res);
    return;
  }

  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found\n");
});

server.listen(PORT, HOST, () => {
  console.error(
    `sniffer-browser MCP listening on http://${HOST}:${PORT}/mcp`
  );
});
