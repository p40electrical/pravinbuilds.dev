import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "post-quantum-godebug-builder",
  name: "GODEBUG & SSH Post-Quantum Policy Builder",
  category: "developer",
  tagline:
    "Generate Go 1.26.12/1.27.5 GODEBUG TLS policies (tlskex, tlsauth, tlsdemote256ecc), GOFIPS140=v1.26.0 build commands, and ssh.Config snippets with handshake CPU-delta estimates from your server mix.",
  description:
    "Build Go GODEBUG policies for tlskex, tlsauth, and tlsdemote256ecc, GOFIPS140=v1.26.0 builds, and ssh.Config snippets with handshake CPU-delta estimates.",
  keywords: [
    "go 1.26.12 post quantum tls godebug",
    "godebug tlskex no256ecc pq",
    "tlsdemote256ecc=0",
    "gofips140 v1.26.0 ml-dsa",
    "go tls handshake cpu overhead estimator",
    "ssh.config keyexchanges mlkem768x25519",
    "ssh-mldsa44-ed25519 host key",
    "go tlsauth pq no256ecc",
  ],
  relatedSlugs: [
    "tailscale-agent-acl-generator",
    "webhook-hmac-verifier",
    "terraform-lockfile-verifier",
  ],
  execution: "local",
  privacyNote:
    "Toolchain choices, go.mod version, SSH policy options, and handshake traffic estimates are processed in this browser tab; nothing is uploaded, and share links keep only the generator settings in the URL hash.",
  howItWorks: [
    "Pick a preset (Default, Compatibility, Strict PQ, or FIPS 140-3), then set the Go version, tlskex, tlsauth, tlsdemote256ecc, GOFIPS140, and SSH policy options.",
    "Enter the go directive from go.mod plus your client handshake CPU baseline, daily handshake volume, and server mix (PQ-capable TLS 1.3, other TLS 1.3, and TLS 1.2).",
    "Review inline errors and notes for tlsauth=pq on Go 1.26.12 or the v1.0.0 FIPS module, malformed go.mod versions, curve preference traps, and SSH ML-KEM or ML-DSA requirements.",
    "Copy the GODEBUG environment line, go.mod godebug block, //go:debug directives, GOFIPS140 build command, ssh.Config snippet, and CPU-delta estimate, or share the settings through the URL hash.",
  ],
  faqs: [
    {
      question: "Does tlsauth=pq work on Go 1.26.12 or with GOFIPS140=certified?",
      answer:
        "No. Go 1.26 has no ML-DSA, and GOFIPS140=certified still selects Go Cryptographic Module v1.0.0 until Go 1.28; both lack ML-DSA, so tlsauth=pq panics at startup. Use Go 1.27.5 with GOFIPS140=v1.26.0 for ML-DSA-only authentication, or choose tlsauth=no256ecc, which rejects P-256 and Ed25519 keys while keeping RSA, P-384, P-521, and ML-DSA working.",
    },
    {
      question:
        "Why does my Go client still show higher handshake CPU after setting tlskex=no256ecc?",
      answer:
        "The Go team says the extra cost of connecting to PQ-capable servers comes from TLS 1.3 proactively sending key shares. Avoid it with either tlskex=pq or the combination tlskex=no256ecc and tlsdemote256ecc=0; the latter still connects to non-PQ TLS 1.3 servers that support P-384 or P-521 at the cost of an extra round-trip. Costs for non-PQ servers (110%-175% in Go's measurements) are not avoidable, and the Go team has not published CPU figures for the combined setting. Also keep go.mod at go 1.24 or newer and leave tls.Config.CurvePreferences unset.",
    },
    {
      question: "When should I override ssh.Config.KeyExchanges or prefer ssh-mldsa44-ed25519?",
      answer:
        "Leave KeyExchanges unset unless you need a stricter policy: since golang.org/x/crypto v0.62.0 the ssh package prefers post-quantum, P-384, P-521, and 3072+ bit Diffie-Hellman key exchanges over curve25519-sha256 and ecdh-sha2-nistp256. Setting ssh.Config.KeyExchanges replaces that list, so include ssh.KeyExchangeMLKEM768X25519 or use only that constant to require PQ (non-PQ peers then fail). For host keys, composite ssh-mldsa44-ed25519 keys need x/crypto v0.60.0+, a Go 1.27+ build, and OpenSSH 10.6+; distribute the new host key first, then set ssh.ClientConfig.HostKeyAlgorithms to prefer it.",
    },
    {
      question: "Is any of my configuration or traffic data uploaded?",
      answer:
        "No. Toolchain choices, go.mod version, SSH policy options, handshake CPU inputs, and the generated snippets are processed locally in this browser tab. The Share button writes only the generator settings into the URL hash, and no input is sent to a server.",
    },
  ],
  datePublished: "2026-12-19",
  supportsEmbed: true,
};
