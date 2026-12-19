import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "web-install-snippet-gen",
  name: "Web Install Snippet Generator",
  category: "frontend",
  tagline:
    "Generate a navigator.install() Web Install API button with beforeinstallprompt, hidden, or help-link fallbacks and copy-ready HTML or JavaScript.",
  description:
    "Generate a copy-ready navigator.install() Web Install API button with beforeinstallprompt, hidden, or help-link fallbacks and error handling.",
  keywords: [
    "navigator.install web install api snippet generator",
    "navigator.install button example",
    "web install api fallback",
    "pwa install button code",
    "beforeinstallprompt snippet",
    "web app install api edge",
  ],
  relatedSlugs: ["cache-control-parser", "json-formatter", "cors-preflight-tester"],
  execution: "local",
  privacyNote:
    "The generator runs in this tab; your app name, URLs, and options never leave the browser, and share links keep state in the URL hash.",
  howItWorks: [
    "Pick whether the button installs this page with navigator.install() or another app by manifest URL. Set the app name, button label, optional manifest ID, and the fallback shown when the browser has no support.",
    "The generator validates the manifest and help URLs, then emits a hidden button that appears only when navigator.install() or a captured beforeinstallprompt event is available. The script calls install() directly from the click handler to keep transient user activation and maps AbortError, DataError, NotAllowedError, SecurityError, and InvalidStateError to status messages.",
    "Choose a drop-in HTML file with styles and markup or a JavaScript-only snippet, then copy it or share the configuration through the URL hash.",
  ],
  faqs: [
    {
      question: "What is navigator.install() and which browsers support it?",
      answer:
        "navigator.install() is the Web Install API method that asks the browser to install a PWA from the current page or from another app's manifest URL. As of December 2026 it ships by default in Edge and Chrome 158+ on desktop Windows, macOS, Linux, and ChromeOS, and is still marked experimental. Safari and Firefox do not support it, so keep the button hidden or offer a fallback instead of relying on it alone.",
    },
    {
      question: "What is the difference between navigator.install() and beforeinstallprompt?",
      answer:
        "beforeinstallprompt fires only when the browser thinks the current page can be installed, and its prompt event can install only the current page and can be used once. navigator.install() can install the current page or another app by manifest URL, can be called from any custom button, and needs transient user activation. When you pass a manifest option, the browser also asks for web-app-installation permission for your site first.",
    },
    {
      question: "Why does navigator.install() reject with DataError?",
      answer:
        "The manifest is missing, unreachable, redirected, or served with a non-JSON Content-Type; required manifest fields are invalid; start_url is not same-origin with the manifest; or the manifest has no id and no manifestId was supplied or the supplied manifestId does not match the computed ID. The generator adds a warning when manifestId is empty so you check the manifest before shipping.",
    },
    {
      question: "Why must navigator.install() be called directly from a click handler?",
      answer:
        "The API requires transient user activation. If you await other work first or call it on a timer, the call rejects with NotAllowedError. The generated click handler calls navigator.install() before anything else and uses aria-disabled instead of disabled so keyboard focus is not lost while the browser prompt is open.",
    },
    {
      question:
        "Can I use navigator.install() inside an iframe or a page with a strict Permissions-Policy?",
      answer:
        "No. Code in an iframe or prerendered document gets InvalidStateError, and a Permissions-Policy that blocks web-app-installation, or a sandboxed document, gets SecurityError. Keep the install button on a top-level HTTPS page and allow web-app-installation=(self) if your site sends a Permissions-Policy header. For another app, the manifest must be reachable over HTTPS without redirects or credentials and share an origin with its start_url.",
    },
    {
      question: "What happens when the user cancels or the app is already installed?",
      answer:
        "Canceling the browser dialog rejects with AbortError; the generated code keeps the button available and shows a short status message. If the app is already installed and the user approves an action such as opening it, the promise resolves with an empty object, and the generated code moves focus to the status element before hiding the button so keyboard focus is not lost.",
    },
  ],
  datePublished: "2026-12-16",
  supportsEmbed: true,
};
