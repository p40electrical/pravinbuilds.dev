import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "nginx-spa-config-generator",
  name: "Nginx SPA Config Generator",
  category: "developer",
  tagline:
    "Generate a production Nginx server block for a React or Vite SPA: try_files history fallback, API and WebSocket proxy headers, security headers, gzip, and TLS redirects.",
  description:
    "Generate a production Nginx reverse proxy config for React or Vite SPAs: try_files fallback, API and WebSocket headers, security headers, and gzip.",
  keywords: [
    "nginx reverse proxy config generator for react spa",
    "nginx 404 on refresh react vite spa",
    "nginx try_files $uri $uri/ /index.html",
    "nginx websocket proxy upgrade headers",
    "nginx security headers spa config",
    "vite nginx config generator",
    "nginx api reverse proxy proxy_set_header",
    "nginx gzip types spa",
  ],
  relatedSlugs: ["cache-control-parser", "docker-run-to-compose", "cors-preflight-tester"],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "Server names, paths, and upstream addresses are validated and turned into Nginx config inside this tab; nothing is uploaded, and Share stores only the form values in the URL hash.",
  howItWorks: [
    "Enter the domain, the absolute path to the built SPA files (the Vite dist folder), and the listen port. Turn TLS on to add the HTTPS server block, HTTP-to-HTTPS redirect, and certbot challenge location.",
    "Optionally add an API prefix and upstream, and a WebSocket path and upstream. The generator writes proxy_set_header blocks, a connection_upgrade map, and the longest-prefix locations that keep those paths ahead of the SPA fallback.",
    "Choose the security headers, CSP, gzip, and static cache options. Every path, hostname, prefix, and port is checked against a strict allowlist so an unsafe value cannot inject Nginx directives.",
    "Review the warnings and verification commands, copy the server block and snippets separately or the full bundle at once, then run sudo nginx -t && sudo systemctl reload nginx.",
  ],
  faqs: [
    {
      question:
        "Why does a React Router page return 404 after refresh in Nginx, and what rule fixes it?",
      answer:
        "Nginx looks for a file or directory that matches the URL, so /dashboard/settings fails when only /index.html exists on disk. Add location / { try_files $uri $uri/ /index.html; } inside the server block and keep index index.html; set. Requests for real files are served directly, and anything else returns the SPA shell so the client router can render. API and WebSocket locations use a longer prefix, so they still win over the fallback.",
    },
    {
      question: "What is the exact Nginx reverse proxy block for WebSockets, and why use a map?",
      answer:
        "Use proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection $connection_upgrade; inside the WebSocket location, with map $http_upgrade $connection_upgrade { default upgrade; '' close; } in the http context. Hardcoding Connection \"upgrade\" sends an upgrade header on every proxied request and breaks upstream keepalive for normal HTTP calls. The map sends upgrade only when the client asked for it. Long-lived sockets also need proxy_read_timeout and proxy_send_timeout above the 60s default.",
    },
    {
      question:
        "Why do my Nginx security headers disappear after I add Cache-Control in a location block?",
      answer:
        "Nginx inherits add_header directives from the previous level only when the current level defines no add_header directive of its own. Adding Cache-Control inside location /assets/ drops every server-level header there. This generator puts the security headers in /etc/nginx/snippets/security-headers.conf and includes that file in each location that calls add_header. The always parameter keeps the headers on 4xx and 5xx responses too.",
    },
    {
      question: "Do I need text/html in gzip_types, and can this config enable Brotli?",
      answer:
        "No. Nginx always compresses text/html when gzip is on and rejects text/html in gzip_types. The generated gzip_types list covers text, CSS, JavaScript, JSON, XML, manifests, and SVG. Brotli is not part of stock Nginx packages; it needs the ngx_brotli module or a distro package such as libnginx-mod-brotli, so the generator leaves gzip on and notes the Brotli requirement instead of emitting directives that would fail nginx -t.",
    },
    {
      question: "Can a value I type into the form inject extra Nginx directives?",
      answer:
        "No. Server names, file paths, API prefixes, WebSocket paths, and upstream URLs are checked against strict character allowlists and length limits. Values that contain spaces, semicolons, braces, quotes, dollar signs, or .. segments are rejected with a field-level error and no config is produced. That keeps a pasted value from closing a block and adding a directive such as a redirect or a new location.",
    },
  ],
  datePublished: "2026-12-26",
  supportsEmbed: true,
};
