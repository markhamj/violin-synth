/** Maps file extensions to MIME types. */
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jsx": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

/** Resolves a URL path to a static file path. */
function toFilePath(pathname: string): string {
  const base = pathname === "/" ? "/index.html" : pathname;
  return `./static${base}`;
}

Deno.serve({ port: 8000 }, async (req: Request) => {
  const url = new URL(req.url);
  const filePath = toFilePath(url.pathname);
  const ext = filePath.slice(filePath.lastIndexOf("."));

  try {
    const file = await Deno.readFile(filePath);
    return new Response(file, {
      headers: {
        "content-type": MIME[ext] ?? "application/octet-stream",
        "cache-control": ext === ".html" ? "no-cache" : "public, max-age=3600",
      },
    });
  } catch {
    return new Response("Not Found", { status: 404 });
  }
});
